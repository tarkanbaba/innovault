import type { Request, Response, Router } from "express";
import type { Directory, RuntimeDirectory } from "./directory.js";
import { validateDirectory } from "./directory.js";
import type { DirectoryConfig, PrismaClient, User } from "./generated/client.js";
import { canAccess, Problem } from "./policy.js";
import { checkPassword, constantEqual, csrfToken, decrypt, digestToken, hashPassword, randomToken } from "./crypto.js";
import { lockPolicy, type Runtime, type Store } from "./runtime.js";
import { loginSchema, parse, passwordSchema, settingsSchema } from "./validation.js";

const idleMs = 15 * 60_000;
const maxMs = 8 * 60 * 60_000;
const verifyMs = 5 * 60_000;
const cookieName = "kasa_session";
export const bindContext = "ldap-bind:1";
const publicFields = (user: User) => ({
  id: user.id, username: user.username, name: user.displayName, role: user.role, source: user.source,
  protected: user.recovery === true, mustChangePassword: user.mustChangePassword,
});
export type Principal = { user: User; token: string; digest: string; csrf: string };

export function runtimeDirectory(row: DirectoryConfig, runtime: Runtime, values = settingsSchema.parse(row.settings), password?: string): RuntimeDirectory {
  const config = { ...values, bindPassword: password || (row.bindCiphertext ? decrypt(row.bindCiphertext, bindContext, runtime.key) : "") };
  validateDirectory(config, runtime.allowedDirectoryEndpoints);
  return config;
}

function cookieOptions(runtime: Runtime) {
  return { httpOnly: true, secure: runtime.publicOrigin.startsWith("https:"), sameSite: "lax" as const, path: runtime.basePath || "/" };
}
function tokenFrom(req: Request) {
  const token = req.headers.cookie?.split(";").map(item => item.trim()).find(item => item.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
  return token && /^[\w-]{43}$/.test(token) ? token : undefined;
}
function authReply(res: Response, user: User, token: string, runtime: Runtime) {
  const csrf = csrfToken(token, runtime.key);
  res.cookie(cookieName, token, { ...cookieOptions(runtime), maxAge: maxMs });
  res.json({ user: publicFields(user), csrf });
}
async function issue(db: Store, user: User, config: DirectoryConfig) {
  const token = randomToken();
  const now = new Date();
  await db.session.create({ data: {
    digest: digestToken(token), userId: user.id, lastSeen: now, expiresAt: new Date(now.getTime() + maxMs),
    ...(user.source === "LDAP" && { directoryVerifiedAt: now, directoryVersion: config.version }),
  } });
  return token;
}

export function requireAdmin(actor: Principal) {
  if (actor.user.role !== "ADMIN") throw new Problem(403, "Sistem yöneticisi yetkisi gerekli.");
}

export async function recheck(db: Store, actor: Principal, config: Pick<DirectoryConfig, "enabled" | "version">, admin = false) {
  const session = await db.session.findUnique({ where: { digest: actor.digest }, include: { user: true } });
  if (!session || !canAccess(session.user, config.enabled) || session.expiresAt.getTime() <= Date.now() || session.lastSeen.getTime() <= Date.now() - idleMs || session.user.mustChangePassword) {
    throw new Problem(401, "Oturumun geçerli değil. Yeniden giriş yap.");
  }
  if (session.user.source === "LDAP" && session.directoryVersion !== config.version) {
    throw new Problem(409, "Dizin ayarları değişti. İşlemi tekrar dene.");
  }
  if (admin && session.user.role !== "ADMIN") throw new Problem(403, "Sistem yöneticisi yetkisi gerekli.");
  return session.user;
}

export function limitPerMinute(maximum: number) {
  const counters = new Map<string, number>();
  let windowAt = Date.now();
  return (key: string) => {
    if (Date.now() - windowAt > 60_000) {
      counters.clear();
      windowAt = Date.now();
    }
    const count = counters.get(key) ?? 0;
    if (count >= maximum || (!count && counters.size >= 10000)) throw new Problem(429, "Çok fazla deneme yapıldı. Bir dakika sonra tekrar dene.");
    counters.set(key, count + 1);
  };
}

export function auth(router: Router, db: PrismaClient, runtime: Runtime, directory: Directory) {
  const ipLimit = limitPerMinute(20);
  const accountLimit = limitPerMinute(6);
  const dummyHash = hashPassword(randomToken());
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!["GET", "HEAD"].includes(req.method) &&
      (req.get("Origin") !== runtime.publicOrigin || req.get("X-Kasa-Request") !== "1")) {
      throw new Problem(403, "İstek kaynağı doğrulanamadı.");
    }
    next();
  });
  router.get("/auth/mode", async (_req, res) => {
    const row = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    res.json({ enabled: row.enabled, preview: Boolean(runtime.preview), ldapTestOnly: Boolean(runtime.ldapTestOnly) });
  });
  router.post("/auth/login", async (req, res) => {
    ipLimit(req.ip ?? "unknown");
    const input = parse(loginSchema, req.body);
    accountLimit(input.username);
    const [user, row] = await Promise.all([
      db.user.findUnique({ where: { username: input.username } }),
      db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } }),
    ]);
    const eligible = user && canAccess(user, row.enabled);
    const verified = eligible && user.source === "LDAP" && user.directoryId
      ? await directory.authenticate(runtimeDirectory(row, runtime), user.username, user.directoryId, input.password)
      : await checkPassword(input.password, eligible && user.passwordHash ? user.passwordHash : await dummyHash);
    if (!eligible || !verified) {
      throw new Problem(401, "Kullanıcı adı, şifre veya hesap erişimi doğrulanamadı.");
    }
    const token = await db.$transaction(async tx => {
      const latest = await lockPolicy(tx);
      const actual = await tx.user.findUnique({ where: { id: user.id } });
      if (!actual || actual.version !== user.version || latest.version !== row.version || !canAccess(actual, latest.enabled)) {
        throw new Problem(401, "Hesap veya giriş modu değişti. Yeniden dene.");
      }
      const oldToken = tokenFrom(req);
      if (oldToken) await tx.session.deleteMany({ where: { digest: digestToken(oldToken) } });
      await tx.session.deleteMany({ where: { userId: user.id, OR: [
        { expiresAt: { lte: new Date() } }, { lastSeen: { lte: new Date(Date.now() - idleMs) } },
      ] } });
      return issue(tx, actual, latest);
    });
    res.locals.securityActor = user;
    authReply(res, user, token, runtime);
  });
  router.use(async (req, res, next) => {
    const token = tokenFrom(req);
    if (!token) throw new Problem(401, "Giriş yapman gerekiyor.");
    const digest = digestToken(token);
    const [session, row] = await Promise.all([
      db.session.findUnique({ where: { digest }, include: { user: true } }),
      db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } }),
    ]);
    const now = Date.now();
    if (!session || session.expiresAt.getTime() <= now || session.lastSeen.getTime() <= now - idleMs || !canAccess(session.user, row.enabled)) {
      if (session) await db.session.deleteMany({ where: { digest } });
      res.clearCookie(cookieName, cookieOptions(runtime));
      throw new Problem(401, "Oturum sonlandı. Yeniden giriş yap.");
    }
    const csrf = csrfToken(token, runtime.key);
    if (!["GET", "HEAD"].includes(req.method) && !constantEqual(csrf, req.get("X-Kasa-CSRF") ?? "")) {
      throw new Problem(403, "Oturum isteği doğrulanamadı. Sayfayı yenile.");
    }
    const { user } = session;
    const mustVerify = user.source === "LDAP" &&
      (session.directoryVersion !== row.version || !session.directoryVerifiedAt || session.directoryVerifiedAt.getTime() <= now - verifyMs);
    if (mustVerify && req.path !== "/auth/logout") {
      const candidate = await directory.find(runtimeDirectory(row, runtime), user.username);
      if (!candidate || candidate.disabled || candidate.id !== user.directoryId) {
        await db.session.deleteMany({ where: { userId: user.id } });
        throw new Problem(401, "Dizin hesabının erişimi doğrulanamadı.");
      }
    }
    if (mustVerify || now - session.lastSeen.getTime() > 30_000) {
      const update = await db.session.updateMany({
        where: { digest },
        data: {
          lastSeen: new Date(now),
          ...(mustVerify && req.path !== "/auth/logout" && { directoryVerifiedAt: new Date(now), directoryVersion: row.version }),
        },
      });
      if (!update.count) throw new Problem(401, "Oturum sonlandı. Yeniden giriş yap.");
    }
    const auth: Principal = { user, token, digest, csrf };
    res.locals.auth = auth;
    if (user.mustChangePassword && !["/auth/session", "/auth/password", "/auth/logout"].includes(req.path)) {
      throw new Problem(403, "İlk giriş şifreni değiştirmen gerekiyor.");
    }
    next();
  });
  router.get("/auth/session", (_req, res) => {
    const actor = principal(res);
    res.json({ user: publicFields(actor.user), csrf: actor.csrf });
  });
  router.post("/auth/logout", async (_req, res) => {
    await db.session.deleteMany({ where: { digest: principal(res).digest } });
    res.clearCookie(cookieName, cookieOptions(runtime));
    res.sendStatus(204);
  });
  router.post("/auth/password", async (req, res) => {
    const actor = principal(res);
    accountLimit(`password:${actor.user.id}`);
    const { currentPassword, newPassword } = parse(passwordSchema, req.body);
    if (actor.user.source !== "LOCAL" || !actor.user.passwordHash) throw new Problem(400, "Dizin parolası kurumun dizininde değiştirilir.");
    if (currentPassword === newPassword) throw new Problem(400, "Yeni şifre geçici veya mevcut şifreden farklı olmalı.");
    if (!await checkPassword(currentPassword, actor.user.passwordHash)) throw new Problem(400, "Mevcut şifre doğrulanamadı.");
    const passwordHash = await hashPassword(newPassword);
    const result = await db.$transaction(async tx => {
      const row = await lockPolicy(tx);
      const session = await tx.session.findUnique({ where: { digest: actor.digest }, include: { user: true } });
      if (!session || !canAccess(session.user, row.enabled) || session.user.passwordHash !== actor.user.passwordHash ||
        session.expiresAt.getTime() <= Date.now() || session.lastSeen.getTime() <= Date.now() - idleMs) throw new Problem(401, "Oturum değişti. Yeniden giriş yap.");
      const user = await tx.user.update({
        where: { id: actor.user.id }, data: { passwordHash, mustChangePassword: false, version: { increment: 1 } },
      });
      await tx.session.deleteMany({ where: { userId: user.id } });
      return { user, token: await issue(tx, user, row) };
    });
    authReply(res, result.user, result.token, runtime);
  });
}

export const principal = (res: Response): Principal => res.locals.auth as Principal;
