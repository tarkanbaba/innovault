import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
export const randomToken = () => randomBytes(32).toString("base64url");
export const digestToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const csrfToken = (token: string, key: Buffer) => createHmac("sha256", key).update("csrf:").update(token).digest("base64url");

export function constantEqual(a: string, b: string) {
  const first = Buffer.from(a);
  const second = Buffer.from(b);
  return first.length === second.length && timingSafeEqual(first, second);
}

async function passwordKey(password: string, salt: Buffer) {
  return await new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 }, (error, value) => {
      if (error) reject(error);
      else resolve(value);
    });
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = await passwordKey(password, salt);
  return `scrypt-v1:${salt.toString("base64url")}:${hash.toString("base64url")}`;
}

export async function checkPassword(password: string, stored: string) {
  const [version, salt, hash] = stored.split(":");
  if (version !== "scrypt-v1" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64url");
  const actual = await passwordKey(password, Buffer.from(salt, "base64url"));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

// Her şifreleme için yeni bir veri anahtarı türetilir. Aynı nonce farklı veri anahtarlarında kullanılabilir.
function dataKey(key: Buffer, salt: Buffer) {
  return createHmac("sha256", key).update("kurum-kasa:aes-gcm:v1:").update(salt).digest();
}

export function encrypt(value: string, context: string, key: Buffer) {
  const salt = randomBytes(32);
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", dataKey(key, salt), nonce);
  cipher.setAAD(Buffer.from(context));
  const ciphertext = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
  return ["v1", salt, nonce, cipher.getAuthTag(), ciphertext].map(item => typeof item === "string" ? item : item.toString("base64url")).join(".");
}

export function decrypt(value: string, context: string, key: Buffer) {
  const [version, salt, nonce, tag, ciphertext] = value.split(".");
  if (version !== "v1" || !salt || !nonce || !tag || ciphertext === undefined) throw new Error("Şifreli veri biçimi geçersiz.");
  const decipher = createDecipheriv("aes-256-gcm", dataKey(key, Buffer.from(salt, "base64url")), Buffer.from(nonce, "base64url"));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
}
