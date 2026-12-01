import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import type { Router } from "express";
import type { Entry, PrismaClient } from "./generated/client.js";
import { principal, recheck } from "./auth.js";
import { decrypt, encrypt } from "./crypto.js";
import { accountStatus, isSuperadmin, Problem, requireLevel } from "./policy.js";
import { protectVaultManagers } from "./admin.js";
import { lockPolicy, type Runtime, type Store } from "./runtime.js";
import { archiveSchema, entrySchema, entrySecrets, fieldsByKind, parse, vaultGrantSchema, deleteEntrySchema, updateVaultSchema } from "./validation.js";
import type { z } from "zod";

const withEditor = { updatedBy: { select: { displayName: true } } } as const;
const listMetadata = {
  id: true, vaultId: true, title: true, kind: true, environment: true, tags: true, username: true,
  version: true, archived: true, updatedAt: true, ...withEditor,
} as const;
const metadata = { ...listMetadata, username: true, fields: true } as const;
type Metadata = Omit<Entry, "ciphertext" | "updatedById" | "username" | "fields"> & {
  updatedBy: { displayName: string }; username?: string | null; fields?: string[];
};
const publicEntry = (entry: Metadata) => ({
  id: entry.id, vault: entry.vaultId, title: entry.title, kind: entry.kind, environment: entry.environment,
  username: entry.username, tags: entry.tags, fields: entry.fields, version: entry.version, archived: entry.archived,
  updatedAt: entry.updatedAt, updatedBy: entry.updatedBy.displayName,
});

async function grant(db: Store, userId: string, vaultId: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: userId } });
  if (isSuperadmin(user)) return await db.vault.findUnique({ where: { id: vaultId }, select: { id: true } }) ? "MANAGE" : undefined;
  return (await db.grant.findUnique({ where: { vaultId_userId: { vaultId, userId } }, select: { level: true } }))?.level;
}
async function getEntry(db: Store, vaultId: string, id: string) {
  const entry = await db.entry.findFirst({ where: { id, vaultId } });
  if (!entry) throw new Problem(404, "Kayıt bulunamadı.");
  return entry;
}
const context = (id: string, vaultId: string) => `entry:${vaultId}:${id}`;
function read(entry: Pick<Entry, "id" | "vaultId" | "ciphertext">, runtime: Runtime) {
  return entrySecrets.parse(JSON.parse(decrypt(entry.ciphertext, context(entry.id, entry.vaultId), runtime.key)));
}

function validateEntry(input: z.infer<typeof entrySchema>, previous: z.infer<typeof entrySecrets>) {
  const fields: readonly string[] = fieldsByKind[input.kind];
  const secrets = entrySecrets.parse(Object.fromEntries(Object.entries({
    ...previous, ...Object.fromEntries(Object.entries(input.secrets).filter(([, value]) => Boolean(value))),
  }).filter(([field]) => fields.includes(field) && !input.removed.some(removed => removed === field))));
  const username = input.kind === "Güvenli not" ? null : input.username || null;
  if (input.kind === "Güvenli not" && !secrets.notes?.trim()) throw new Problem(400, "Güvenli not içeriği gerekli.", { notes: "Güvenli not içeriği gerekli." });
  if (input.kind === "Sunucu hesabı") {
    if (!username || !secrets.host?.trim() || !secrets.password?.trim()) throw new Problem(400, "Sunucu hesabı için sunucu adresi, kullanıcı adı ve şifre gerekli.", { username: "Sunucu hesabı için sunucu adresi, kullanıcı adı ve şifre gerekli.", host: "Sunucu hesabı için sunucu adresi, kullanıcı adı ve şifre gerekli.", password: "Sunucu hesabı için sunucu adresi, kullanıcı adı ve şifre gerekli." });
    const address = secrets.host.trim();
    const bareHost = address.startsWith("[") && address.endsWith("]") ? address.slice(1, -1) : address;
    if (/[\s/@?#\\]/.test(address) || (address.includes(":") && isIP(bareHost) !== 6)) {
      throw new Problem(400, "Sunucu adresine domain veya IP gir. Portu ayrı alana yaz.", { host: "Sunucu adresine domain veya IP gir. Portu ayrı alana yaz." });
    }
    secrets.host = address;
    secrets.port ??= "22";
    if (!/^\d+$/.test(secrets.port) || Number(secrets.port) < 1 || Number(secrets.port) > 65535) throw new Problem(400, "Sunucu portu 1–65535 arasında bir sayı olmalı.", { port: "Sunucu portu 1–65535 arasında bir sayı olmalı." });
  }
  if (input.kind === "Web erişimi") {
    if (!username || !secrets.password?.trim()) throw new Problem(400, "Web erişimi için kullanıcı adı ve şifre gerekli.", { username: "Web erişimi için kullanıcı adı ve şifre gerekli.", password: "Web erişimi için kullanıcı adı ve şifre gerekli." });
    secrets.protocol ??= "https";
    const host = secrets.host?.trim();
    if (!host || /[\s/@?#\\]/.test(host)) throw new Problem(400, "Sunucu adresine yalnızca domain veya IP gir. Portu ayrı alana yaz.", { host: "Sunucu adresine yalnızca domain veya IP gir. Portu ayrı alana yaz." });
    const bracketed = host.startsWith("[") && host.endsWith("]");
    const bareHost = bracketed ? host.slice(1, -1) : host;
    if ((host.includes(":") || bracketed) && isIP(bareHost) !== 6) throw new Problem(400, "Sunucu adresine yalnızca domain veya IP gir.", { host: "Sunucu adresine yalnızca domain veya IP gir." });
    if (secrets.port && (!/^\d+$/.test(secrets.port) || Number(secrets.port) < 1 || Number(secrets.port) > 65535)) throw new Problem(400, "Port 1–65535 arasında bir sayı olmalı.", { port: "Port 1–65535 arasında bir sayı olmalı." });
    const path = secrets.path || "/";
    if (!path.startsWith("/") || path.startsWith("//") || /[\r\n\\]/.test(path)) throw new Problem(400, "URL yolu tek / ile başlamalı.", { path: "URL yolu tek / ile başlamalı." });
    try {
      const url = new URL(`${secrets.protocol}://${isIP(bareHost) === 6 ? `[${bareHost}]` : bareHost}${secrets.port ? `:${secrets.port}` : ""}${path}`);
      if (!url.hostname || url.username || url.password) throw new Error();
      secrets.url = url.href;
    } catch {
      throw new Problem(400, "Web adresi oluşturulamadı. Adres, port ve yolu kontrol et.", { host: "Web adresi oluşturulamadı. Adres, port ve yolu kontrol et." });
    }
  }
  if (input.kind === "SSH anahtarı") {
    if (!username || !secrets.host?.trim() || !secrets.privateKey?.trim()) throw new Problem(400, "SSH kaydı için sunucu, kullanıcı adı ve özel anahtar gerekli.", { host: "SSH kaydı için sunucu, kullanıcı adı ve özel anahtar gerekli.", username: "SSH kaydı için sunucu, kullanıcı adı ve özel anahtar gerekli.", privateKey: "SSH kaydı için sunucu, kullanıcı adı ve özel anahtar gerekli." });
    secrets.port ??= "22";
    if (!/^\d+$/.test(secrets.port) || Number(secrets.port) < 1 || Number(secrets.port) > 65535) throw new Problem(400, "SSH portu 1–65535 arasında bir sayı olmalı.", { port: "SSH portu 1–65535 arasında bir sayı olmalı." });
    if (!/^-----BEGIN (OPENSSH PRIVATE KEY|RSA PRIVATE KEY|EC PRIVATE KEY|DSA PRIVATE KEY|PRIVATE KEY|ENCRYPTED PRIVATE KEY)-----\r?\n[\s\S]+\r?\n-----END \1-----\s*$/.test(secrets.privateKey.trim())) {
      throw new Problem(400, "Özel anahtarı BEGIN ve END satırlarıyla birlikte OpenSSH veya PEM biçiminde gir.", { privateKey: "Özel anahtarı BEGIN ve END satırlarıyla birlikte OpenSSH veya PEM biçiminde gir." });
    }
  }
  if (input.kind === "Uygulama hesabı") {
    if (!username || (!secrets.password?.trim() && !secrets.token?.trim())) throw new Problem(400, "Kullanıcı adı ile şifre veya token gerekli.", { username: "Kullanıcı adı ile şifre veya token gerekli.", password: "Kullanıcı adı ile şifre veya token gerekli." });
    if (secrets.url && !/^https?:\/\/[^\s]+$/i.test(secrets.url)) throw new Problem(400, "Bağlantı URL’si http:// veya https:// ile başlamalı.", { url: "Bağlantı URL’si http:// veya https:// ile başlamalı." });
  }
  if (input.kind === "Veritabanı") {
    const validPort = /^\d+$/.test(secrets.port ?? "") && Number(secrets.port) >= 1 && Number(secrets.port) <= 65535;
    if (secrets.port && !validPort) throw new Problem(400, "Port 1–65535 arasında bir sayı olmalı.", { port: "Port 1–65535 arasında bir sayı olmalı." });
    if (!username || !secrets.password?.trim() || !(secrets.tns?.trim() || (secrets.host && validPort && secrets.service))) {
      throw new Problem(400, "Kullanıcı adı, şifre ve TNS veya sunucu bağlantı bilgileri gerekli.", { username: "Kullanıcı adı, şifre ve TNS veya sunucu bağlantı bilgileri gerekli.", password: "Kullanıcı adı, şifre ve TNS veya sunucu bağlantı bilgileri gerekli.", tns: "Kullanıcı adı, şifre ve TNS veya sunucu bağlantı bilgileri gerekli.", host: "Kullanıcı adı, şifre ve TNS veya sunucu bağlantı bilgileri gerekli.", port: "Kullanıcı adı, şifre ve TNS veya sunucu bağlantı bilgileri gerekli.", service: "Kullanıcı adı, şifre ve TNS veya sunucu bağlantı bilgileri gerekli." });
    }
  }
  return { username, secrets };
}

export function vaultRoutes(router: Router, db: PrismaClient, runtime: Runtime) {
  router.patch("/vaults/:vaultId", async (req, res) => {
    const actor = principal(res);
    const id = String(req.params.vaultId);
    const { name, description, previous } = parse(updateVaultSchema, req.body);
    const saved = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      await recheck(tx, actor, config);
      requireLevel(await grant(tx, actor.user.id, id), "MANAGE");
      const current = await tx.vault.findUniqueOrThrow({ where: { id } });
      if (current.name !== previous.name || current.description !== previous.description) {
        throw new Problem(409, "Kasa bilgileri başka bir oturumda değişti. Sayfayı yenileyip tekrar dene.");
      }
      if (await tx.vault.findFirst({ where: { id: { not: id }, name: { equals: name, mode: "insensitive" } }, select: { id: true } })) {
        throw new Problem(409, "Bu adda bir kasa zaten var.");
      }
      return tx.vault.update({ where: { id }, data: { name, description } });
    });
    res.json({ ...saved, level: "MANAGE" });
  });
  router.delete("/vaults/:vaultId", async (req, res) => {
    const actor = principal(res);
    await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config);
      if (!isSuperadmin(user)) throw new Problem(403, "Kasa silmek için korumalı süperadmin yetkisi gerekli.");
      const id = String(req.params.vaultId);
      if (!await tx.vault.findUnique({ where: { id }, select: { id: true } })) throw new Problem(404, "Kasa bulunamadı.");
      await tx.entry.deleteMany({ where: { vaultId: id } });
      await tx.grant.deleteMany({ where: { vaultId: id } });
      await tx.vault.delete({ where: { id } });
    });
    res.sendStatus(204);
  });
  router.delete("/vaults/:vaultId/entries/:id", async (req, res) => {
    const actor = principal(res);
    const { version } = parse(deleteEntrySchema, req.body);
    await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config);
      if (!isSuperadmin(user)) throw new Problem(403, "Kayıt silmek için korumalı süperadmin yetkisi gerekli.");
      const entry = await getEntry(tx, String(req.params.vaultId), String(req.params.id));
      if (entry.version !== version) throw new Problem(409, "Kayıt değişti. Yeniden aç.");
      await tx.entry.delete({ where: { id: entry.id } });
    });
    res.sendStatus(204);
  });
  router.get("/vaults", async (_req, res) => {
    const actor = principal(res);
    if (isSuperadmin(actor.user)) {
      const vaults = await db.vault.findMany({ orderBy: { name: "asc" } });
      res.json(vaults.map(vault => ({ ...vault, level: "MANAGE" })));
      return;
    }
    const memberships = await db.grant.findMany({ where: { userId: actor.user.id }, include: { vault: true }, orderBy: { vaultId: "asc" } });
    res.json(memberships.map(item => ({ ...item.vault, level: item.level })));
  });
  router.get("/entries", async (_req, res) => {
    const actor = principal(res);
    const entries = await db.entry.findMany({
      where: { ...(isSuperadmin(actor.user) ? {} : { vault: { grants: { some: { userId: actor.user.id } } } }) }, orderBy: { updatedAt: "desc" }, select: listMetadata,
    });
    res.json(entries.map(publicEntry));
  });
  router.get("/vaults/:vaultId/entries/:id", async (req, res) => {
    const actor = principal(res);
    const { vaultId, id } = { vaultId: String(req.params.vaultId), id: String(req.params.id) };
    const entry = await db.entry.findFirst({
      where: { id, vaultId, ...(isSuperadmin(actor.user) ? {} : { vault: { grants: { some: { userId: actor.user.id } } } }) }, select: { ...metadata, ciphertext: true },
    });
    if (!entry) throw new Problem(404, "Kayıt bulunamadı.");
    const hidden = new Set(["password", "privateKey", "passphrase", "token"]);
    const values = Object.fromEntries(Object.entries(read(entry, runtime)).filter(([field]) => entry.fields.includes(field) && !hidden.has(field)));
    res.json({ ...publicEntry(entry), values });
  });
  router.get("/vaults/:vaultId/access", async (req, res) => {
    const actor = principal(res);
    const vaultId = String(req.params.vaultId);
    requireLevel(await grant(db, actor.user.id, vaultId), "MANAGE");
    const config = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    const users = await db.user.findMany({
      select: { id: true, displayName: true, username: true, source: true, active: true, recovery: true, grants: { where: { vaultId }, select: { level: true } } },
      orderBy: { displayName: "asc" },
    });
    res.json(users.map(user => ({
      id: user.id, name: user.displayName, username: user.username, source: user.source,
      status: accountStatus(user, config.enabled), level: user.grants[0]?.level, protected: user.recovery === true,
    })));
  });
  router.put("/vaults/:vaultId/access", async (req, res) => {
    const actor = principal(res);
    const vaultId = String(req.params.vaultId);
    const { userId, level } = parse(vaultGrantSchema, req.body);
    res.locals.securityTargetId = userId;
    if (actor.user.id === userId && !isSuperadmin(actor.user)) throw new Problem(403, "Kendi kasa erişimini değiştiremezsin.");
    await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      await recheck(tx, actor, config);
      requireLevel(await grant(tx, actor.user.id, vaultId), "MANAGE");
      const target = await tx.user.findUnique({ where: { id: userId } });
      if (!target) throw new Problem(404, "Kullanıcı bulunamadı.");
      if (target.recovery) throw new Problem(403, "Kurtarma hesabının kasa erişimi bu ekrandan değiştirilemez.");
      if (level !== "MANAGE") await protectVaultManagers(tx, userId, [vaultId]);
      if (level) await tx.grant.upsert({ where: { vaultId_userId: { vaultId, userId } }, create: { vaultId, userId, level }, update: { level } });
      else await tx.grant.deleteMany({ where: { vaultId, userId } });
      await tx.user.update({ where: { id: userId }, data: { version: { increment: 1 } } });
    });
    res.sendStatus(204);
  });
  router.post("/vaults/:vaultId/entries", async (req, res) => {
    const actor = principal(res);
    const vaultId = String(req.params.vaultId);
    const input = parse(entrySchema, req.body);
    if (input.version !== 0) throw new Problem(400, "Yeni kayıt sürümü geçersiz.");
    const result = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      await recheck(tx, actor, config);
      requireLevel(await grant(tx, actor.user.id, vaultId), "WRITE");
      const { username, secrets } = validateEntry(input, {});
      const id = randomUUID();
      const created = await tx.entry.create({
        data: {
          id, vaultId, title: input.title, kind: input.kind, environment: input.environment, tags: input.tags, username,
          ciphertext: encrypt(JSON.stringify(secrets), context(id, vaultId), runtime.key), fields: Object.keys(secrets), updatedById: actor.user.id,
        }, select: metadata,
      });
      return created;
    });
    res.locals.securityTargetId = result.id;
    res.status(201).json(publicEntry(result));
  });
  router.post("/vaults/:vaultId/entries/:id/duplicate", async (req, res) => {
    const actor = principal(res);
    const vaultId = String(req.params.vaultId);
    const input = parse(entrySchema, req.body);
    const result = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config);
      requireLevel(await grant(tx, user.id, vaultId), "WRITE");
      const source = await getEntry(tx, vaultId, String(req.params.id));
      if (source.archived || source.version !== input.version) {
        throw new Problem(409, "Kaynak kayıt değişti veya arşivlendi. Kaydı yeniden açıp çoğalt.");
      }
      const { username, secrets } = validateEntry(input, read(source, runtime));
      const id = randomUUID();
      return tx.entry.create({
        data: {
          id, vaultId, title: input.title, kind: input.kind, environment: input.environment, tags: input.tags, username,
          ciphertext: encrypt(JSON.stringify(secrets), context(id, vaultId), runtime.key), fields: Object.keys(secrets), updatedById: user.id,
        }, select: metadata,
      });
    });
    res.locals.securityTargetId = result.id;
    res.status(201).json(publicEntry(result));
  });
  router.patch("/vaults/:vaultId/entries/:id", async (req, res) => {
    const actor = principal(res);
    const { vaultId, id } = { vaultId: String(req.params.vaultId), id: String(req.params.id) };
    const input = parse(entrySchema, req.body);
    const result = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      await recheck(tx, actor, config);
      requireLevel(await grant(tx, actor.user.id, vaultId), "WRITE");
      const current = await getEntry(tx, vaultId, id);
      if (input.version !== current.version || current.archived) throw new Problem(409, "Kayıt değişti veya arşivlendi. Yeniden aç.");
      const { username, secrets } = validateEntry(input, read(current, runtime));
      const saved = await tx.entry.update({
        where: { id }, data: {
          title: input.title, kind: input.kind, environment: input.environment, tags: input.tags, username,
          ciphertext: encrypt(JSON.stringify(secrets), context(id, vaultId), runtime.key), fields: Object.keys(secrets),
          updatedById: actor.user.id, version: { increment: 1 },
        }, select: metadata,
      });
      return saved;
    });
    res.json(publicEntry(result));
  });
  router.patch("/vaults/:vaultId/entries/:id/archive", async (req, res) => {
    const actor = principal(res);
    const { vaultId, id } = { vaultId: String(req.params.vaultId), id: String(req.params.id) };
    const { version, archived } = parse(archiveSchema, req.body);
    await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      await recheck(tx, actor, config);
      requireLevel(await grant(tx, actor.user.id, vaultId), "WRITE");
      const current = await getEntry(tx, vaultId, id);
      if (current.version !== version) throw new Problem(409, "Kayıt değişti. Yeniden aç.");
      await tx.entry.update({ where: { id }, data: { archived, updatedById: actor.user.id, version: { increment: 1 } } });
    });
    res.sendStatus(204);
  });
  router.post("/vaults/:vaultId/entries/:id/secrets/:field/:action", async (req, res) => {
    const actor = principal(res);
    const { vaultId, id, field, action } = req.params as Record<string, string>;
    if (!["reveal", "copy"].includes(action)) throw new Problem(404, "İşlem bulunamadı.");
    const value = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config);
      const entry = await tx.entry.findFirst({ where: {
        id, vaultId, ...(isSuperadmin(user) ? {} : { vault: { grants: { some: { userId: user.id } } } }),
      } });
      if (!entry) throw new Problem(404, "Kasa veya kayıt bulunamadı.");
      if (!entry.fields.includes(field)) throw new Problem(404, "Alan bulunamadı.");
      const secret = read(entry, runtime)[field as keyof z.infer<typeof entrySecrets>];
      return secret;
    });
    res.json({ value });
  });
}
