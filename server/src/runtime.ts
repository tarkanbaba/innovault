import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, type Prisma } from "./generated/client.js";
import { decrypt, hashPassword } from "./crypto.js";
import { defaultSettings, newPassword, parse, username } from "./validation.js";
import type { SecurityLog } from "./security-log.js";
import { readMasterKey } from "./key-backup.js";

export type Store = Prisma.TransactionClient;
export type Runtime = {
  publicOrigin: string;
  basePath: string;
  key: Buffer;
  allowedDirectoryEndpoints: ReadonlySet<string>;
  trustedProxies?: string[];
  preview?: boolean;
  ldapTestOnly?: boolean;
  securityLog?: SecurityLog;
};

export function connect(url: string, max = 8) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url, max, connectionTimeoutMillis: 4000 }) });
}

export function environment() {
  const secret = (name: string) => {
    const file = process.env[`${name}_FILE`];
    return file ? readFileSync(file, "utf8").trim() : process.env[name];
  };
  const basePath = process.env.APP_BASE_PATH ?? "/innovault";
  if (basePath && !/^\/[a-z0-9-]+(?:\/[a-z0-9-]+)*$/.test(basePath)) throw new Error("APP_BASE_PATH geçersiz.");
  const origin = new URL(process.env.PUBLIC_ORIGIN ?? "http://127.0.0.1:3000");
  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname);
  if (origin.protocol !== "https:" && (!loopback || process.env.NODE_ENV === "production" || origin.protocol !== "http:")) throw new Error("PUBLIC_ORIGIN HTTPS olmalı.");
  if (process.env.NODE_ENV === "production" && (!process.env.KASA_KEY_FILE || process.env.KASA_KEY)) {
    throw new Error("Üretimde anahtar yalnızca KASA_KEY_FILE üzerinden sağlanmalı.");
  }
  if (origin.username || origin.password || origin.pathname !== "/" || origin.search || origin.hash) throw new Error("PUBLIC_ORIGIN yalnızca protokol, sunucu ve port içermeli.");
  const key = process.env.KASA_KEY_FILE ? readMasterKey(process.env.KASA_KEY_FILE) : Buffer.from(secret("KASA_KEY") ?? "", "base64url");
  const url = secret("DATABASE_URL");
  if (key.length !== 32 || !url) throw new Error("32 baytlık KASA_KEY ve DATABASE_URL yapılandırılmalı.");
  return {
    url, host: process.env.API_HOST ?? "127.0.0.1", port: Number(process.env.API_PORT ?? "4100"),
    securityLogDirectory: process.env.SECURITY_LOG_DIR ?? "./.security-logs",
    config: {
      basePath, publicOrigin: origin.origin, key,
      allowedDirectoryEndpoints: new Set((process.env.LDAP_ALLOWED_ENDPOINTS ?? "").toLowerCase().split(",").map(value => value.trim()).filter(Boolean)),
      trustedProxies: (process.env.TRUST_PROXY ?? "").split(",").map(value => value.trim()).filter(Boolean),
    } satisfies Runtime,
  };
}

export async function lockPolicy(db: Store) {
  await db.$queryRaw`SELECT id FROM "DirectoryConfig" WHERE id = 1 FOR UPDATE`;
  return db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
}

// Fail before accepting writes if the configured key cannot open existing data.
// This is a read-only check, not a rotation or re-encryption operation.
export async function verifyStoredKey(db: PrismaClient, key: Buffer) {
  const [directory, entry, personal] = await Promise.all([
    db.directoryConfig.findUnique({ where: { id: 1 }, select: { bindCiphertext: true } }),
    db.entry.findFirst({ select: { id: true, vaultId: true, ciphertext: true } }),
    db.personalEntry.findFirst({ select: { id: true, ownerId: true, ciphertext: true } }),
  ]);
  try {
    if (directory?.bindCiphertext) decrypt(directory.bindCiphertext, "ldap-bind:1", key);
    if (entry) decrypt(entry.ciphertext, `entry:${entry.vaultId}:${entry.id}`, key);
    if (personal) decrypt(personal.ciphertext, `personal:${personal.ownerId}:${personal.id}`, key);
  } catch { throw new Error("Anahtar mevcut şifreli verilerle doğrulanamadı. Mevcut anahtar dosyasını ve yedeğini kontrol edin."); }
}

export async function bootstrap(db: PrismaClient, options: { recoveryUsername?: string; recoveryPassword?: string | (() => string) } = {}) {
  await db.directoryConfig.upsert({
    where: { id: 1 }, create: { id: 1, settings: defaultSettings }, update: {},
  });
  const configured = await db.user.findUnique({ where: { recovery: true } });
  if (configured) return configured;
  const account = parse(username, options.recoveryUsername);
  const initial = typeof options.recoveryPassword === "function" ? options.recoveryPassword() : options.recoveryPassword;
  const passwordHash = await hashPassword(parse(newPassword, initial));
  return db.$transaction(async tx => {
    await lockPolicy(tx);
    const existing = await tx.user.findUnique({ where: { recovery: true } });
    if (existing) return existing;
    return tx.user.create({
      data: { username: account, passwordHash, active: true, recovery: true, role: "ADMIN", firstName: "Kurtarma", lastName: "Yöneticisi", displayName: "Kurtarma Yöneticisi" },
    });
  }, { timeout: 15000 });
}
