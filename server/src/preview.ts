import { mkdir, readFile, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { createApp } from "./app.js";
import { previewDatabase, previewDirectory, previewEndpoints, seedPreview } from "./preview-data.js";

if (process.env.NODE_ENV === "production") throw new Error("Örnek dizin üretimde çalıştırılamaz.");
const folder = resolve(process.env.KASA_PREVIEW_DIR ?? ".preview");
await mkdir(folder, { recursive: true });
const keyPath = resolve(folder, "key");
await writeFile(keyPath, randomBytes(32), { flag: "wx", mode: 0o600 }).catch(error => {
  if (error.code !== "EEXIST") throw error;
});
const key = await readFile(keyPath);
if (key.length !== 32) throw new Error("Önizleme anahtarı geçersiz.");
const { db, close } = await previewDatabase(resolve(folder, "db"));
await seedPreview(db, key);
const port = Number(process.env.API_PORT ?? "4100");
const basePath = process.env.APP_BASE_PATH ?? "/innovault";
const publicOrigin = process.env.PUBLIC_ORIGIN ?? "http://127.0.0.1:3000";
const server = createApp(db, { key, basePath, publicOrigin, allowedDirectoryEndpoints: previewEndpoints, preview: true }, previewDirectory)
  .listen(port, "127.0.0.1", () => console.log(`Örnek InnoVault API: http://127.0.0.1:${port}${basePath}/api/v1`));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => server.close(() => { void close(); }));
}
