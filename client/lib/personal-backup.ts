export type PersonalItem = {
  title: string; kind: "Hesap / Parola" | "Güvenli not"; username?: string; tags: string[]; archived: boolean;
  secrets: { password?: string; url?: string; notes?: string };
};
export type PersonalBackup = { format: "innovault.personal"; version: 1; exportedAt: string; entries: PersonalItem[] };
export const maxFileBytes = 10 * 1024 * 1024;
const maxPlainBytes = 6 * 1024 * 1024;
const iterations = 600_000;
const encoder = new TextEncoder();
const aad = encoder.encode("innovault.personal.encrypted.v1");
const columns = ["format", "title", "kind", "username", "password", "url", "notes", "tags", "archived"];
const fail = () => new Error("Dosya geçerli bir InnoVault kişisel kasa yedeği değil.");
const object = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const string = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;

// The server validates again before the atomic import. This first check also
// keeps malformed files and excessive KDF parameters out of the browser UI.
export function validateBackup(value: unknown): PersonalBackup {
  if (!object(value) || value.format !== "innovault.personal" || value.version !== 1 || typeof value.exportedAt !== "string" || !Number.isFinite(Date.parse(value.exportedAt)) || !Array.isArray(value.entries) || value.entries.length < 1 || value.entries.length > 1000) throw fail();
  const entries: PersonalItem[] = value.entries.map(item => {
    if (!object(item) || !string(item.title, 100) || !item.title.trim() || !["Hesap / Parola", "Güvenli not"].includes(String(item.kind)) ||
      (item.username !== undefined && !string(item.username, 255)) || typeof item.archived !== "boolean" || !Array.isArray(item.tags) || item.tags.length > 30 || !item.tags.every(tag => string(tag, 60) && tag.trim()) || !object(item.secrets)) throw fail();
    const secrets = item.secrets;
    if (Object.keys(secrets).some(key => !["password", "url", "notes"].includes(key)) ||
      (secrets.password !== undefined && !string(secrets.password, 4096)) || (secrets.url !== undefined && !string(secrets.url, 2048)) || (secrets.notes !== undefined && !string(secrets.notes, 16000))) throw fail();
    if (item.kind === "Hesap / Parola" ? !secrets.password : typeof secrets.notes !== "string" || !secrets.notes.trim()) throw fail();
    return { title: item.title, kind: item.kind as PersonalItem["kind"], ...(item.username !== undefined && { username: item.username as string }), tags: item.tags as string[], archived: item.archived, secrets: { ...secrets } };
  });
  const backup: PersonalBackup = { format: "innovault.personal", version: 1, exportedAt: value.exportedAt, entries };
  if (encoder.encode(JSON.stringify(backup)).byteLength > maxPlainBytes) throw new Error("Yedek çok büyük. Daha küçük bir dosya kullan.");
  return backup;
}
function base64(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
function decode(value: unknown, length?: number) {
  if (typeof value !== "string" || value.length > maxFileBytes * 1.4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw fail();
  const bytes = Uint8Array.from(atob(value), char => char.charCodeAt(0));
  if (length !== undefined && bytes.length !== length) throw fail();
  return bytes;
}
async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", iterations, salt }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function encryptBackup(backup: PersonalBackup, password: string) {
  if (password.length < 12 || password.length > 512) throw new Error("Yedek parolası 12–512 karakter olmalı.");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, await key(password, salt), encoder.encode(JSON.stringify(validateBackup(backup))));
  return JSON.stringify({ format: "innovault.personal.encrypted", version: 1, kdf: { name: "PBKDF2-SHA256", iterations, salt: base64(salt) }, cipher: { name: "AES-256-GCM", iv: base64(iv), data: base64(new Uint8Array(data)) } });
}
export function isEncrypted(value: unknown): boolean { return object(value) && value.format === "innovault.personal.encrypted"; }
export async function decryptBackup(value: unknown, password: string): Promise<PersonalBackup> {
  if (!object(value) || value.format !== "innovault.personal.encrypted" || value.version !== 1 || !object(value.kdf) || value.kdf.name !== "PBKDF2-SHA256" || value.kdf.iterations !== iterations || !object(value.cipher) || value.cipher.name !== "AES-256-GCM") throw fail();
  if (!password || password.length > 512) throw new Error("Yedek parolasını gir.");
  const salt = decode(value.kdf.salt, 16);
  const iv = decode(value.cipher.iv, 12);
  const data = decode(value.cipher.data);
  let clear: ArrayBuffer;
  try { clear = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad, tagLength: 128 }, await key(password, salt), data); }
  catch { throw new Error("Yedek açılamadı. Parola hatalı veya dosya değiştirilmiş olabilir."); }
  return validateBackup(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(clear)));
}

// Reversible spreadsheet-formula escaping. The format marker identifies these
// files so import can remove exactly the one escape prefix we added.
const dangerous = (value: string) => /^[\s]*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value);
const protect = (value: string) => dangerous(value) || value.startsWith("'") ? `'${value}` : value;
const unprotect = (value: string) => value.startsWith("'") && (dangerous(value.slice(1)) || value[1] === "'") ? value.slice(1) : value;
export function backupCsv(backup: PersonalBackup) {
  const quote = (value: string) => `"${protect(value).replaceAll('"', '""')}"`;
  return "\ufeff" + [columns, ...validateBackup(backup).entries.map(item => ["innovault.personal.csv.v1", item.title, item.kind, item.username ?? "", item.secrets.password ?? "", item.secrets.url ?? "", item.secrets.notes ?? "", JSON.stringify(item.tags), String(item.archived)])].map(row => row.map(quote).join(",")).join("\r\n");
}
export function parseBackupCsv(input: string): PersonalBackup {
  const text = input.replace(/^\ufeff/, "");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false, closed = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else { quoted = false; closed = true; } }
      else cell += char;
    } else if (char === '"' && !cell && !closed) quoted = true;
    else if (char === ",") { row.push(cell); cell = ""; closed = false; }
    else if (char === "\r" || char === "\n") { if (char === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; closed = false; }
    else { if (closed || char === '"') throw fail(); cell += char; }
    if (rows.length > 1001) throw fail();
  }
  if (quoted) throw fail();
  if (cell || row.length || closed) { row.push(cell); rows.push(row); }
  if (JSON.stringify(rows.shift()) !== JSON.stringify(columns)) throw fail();
  const entries = rows.map(row => {
    if (row.length !== columns.length) throw fail();
    const [format, title, kind, username, password, url, notes, tags, archived] = row.map(unprotect);
    if (format !== "innovault.personal.csv.v1" || !["true", "false"].includes(archived)) throw fail();
    return { title, kind, username: username || undefined, tags: JSON.parse(tags), archived: archived === "true", secrets: { ...(password && { password }), ...(url && { url }), ...(notes && { notes }) } };
  });
  return validateBackup({ format: "innovault.personal", version: 1, exportedAt: new Date().toISOString(), entries });
}
