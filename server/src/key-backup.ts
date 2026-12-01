import { createCipheriv, createDecipheriv, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { lstatSync, readFileSync } from "node:fs";
import { z } from "zod";

export function readMasterKey(file: string) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 128) throw new Error("Anahtar dosyası geçersiz.");
  if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) throw new Error("Anahtar dosyasına yalnızca sahibi erişebilmeli (chmod 600).");
  const value = readFileSync(file, "utf8").trim();
  if (!/^[\w-]{43}$/.test(value)) throw new Error("Anahtar 32 baytlık base64url biçiminde olmalı.");
  const key = Buffer.from(value, "base64url");
  if (key.length !== 32 || key.toString("base64url") !== value) throw new Error("Anahtar biçimi geçersiz.");
  return key;
}

const envelope = z.strictObject({
  format: z.literal("innovault.master-key.backup"), version: z.literal(1),
  kdf: z.literal("scrypt-N65536-r8-p2"),
  salt: z.string().regex(/^[\w-]{22}$/), iv: z.string().regex(/^[\w-]{16}$/),
  tag: z.string().regex(/^[\w-]{22}$/), ciphertext: z.string().regex(/^[\w-]{43}$/),
});
const aad = Buffer.from("innovault.master-key.backup.v1");
async function wrappingKey(password: string, salt: Buffer) {
  if (password.length < 12 || password.length > 512) throw new Error("Yedek parolası 12–512 karakter olmalı.");
  return new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 32, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 }, (error, key) => error ? reject(error) : resolve(key)));
}
export async function backupMasterKey(key: Buffer, password: string) {
  if (key.length !== 32) throw new Error("Anahtar uzunluğu geçersiz.");
  const salt = randomBytes(16), iv = randomBytes(12);
  const derived = await wrappingKey(password, salt);
  try {
    const cipher = createCipheriv("aes-256-gcm", derived, iv);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(key), cipher.final()]);
    return JSON.stringify({ format: "innovault.master-key.backup", version: 1, kdf: "scrypt-N65536-r8-p2", salt: salt.toString("base64url"), iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), ciphertext: ciphertext.toString("base64url") }) + "\n";
  } finally { derived.fill(0); }
}
export async function restoreMasterKey(value: string, password: string) {
  if (Buffer.byteLength(value) > 2048) throw new Error("Anahtar yedeği biçimi geçersiz.");
  const parsed = envelope.parse(JSON.parse(value));
  const derived = await wrappingKey(password, Buffer.from(parsed.salt, "base64url"));
  try {
    const decipher = createDecipheriv("aes-256-gcm", derived, Buffer.from(parsed.iv, "base64url"));
    decipher.setAAD(aad);
    decipher.setAuthTag(Buffer.from(parsed.tag, "base64url"));
    const key = Buffer.concat([decipher.update(Buffer.from(parsed.ciphertext, "base64url")), decipher.final()]);
    if (key.length !== 32) throw new Error("Anahtar uzunluğu geçersiz.");
    return key;
  } finally { derived.fill(0); }
}
export const sameMasterKey = (a: Buffer, b: Buffer) => a.length === b.length && timingSafeEqual(a, b);
