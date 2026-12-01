import { randomBytes } from "node:crypto";
import { isIP } from "node:net";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createApp } from "./app.js";
import { randomToken } from "./crypto.js";
import { previewDatabase } from "./preview-data.js";
import { bootstrap } from "./runtime.js";
import { configSchema, defaultSettings, parse } from "./validation.js";

if (process.env.NODE_ENV === "production") throw new Error("Yerel LDAP testi üretimde çalıştırılamaz.");
const input = process.env.KASA_LDAP_TEST_ENDPOINT;
if (!input) throw new Error("KASA_LDAP_TEST_ENDPOINT değerini ldap://sunucu:port biçiminde gir.");
const { enabled, version, bindPassword: _unused, ...settings } = parse(configSchema, {
  ...defaultSettings, host: input, port: 0, baseDN: process.env.KASA_LDAP_TEST_BASE_DN ?? "",
  startTLS: process.env.KASA_LDAP_TEST_STARTTLS === "1", enabled: false, version: 1,
});
const endpoint = (host: string, port: number) => `${isIP(host) === 6 ? `[${host}]` : host}:${port}`;
const aliases = (process.env.KASA_LDAP_TEST_ALIASES ?? "").split(",").map(value => value.trim()).filter(Boolean);
const allowedDirectoryEndpoints = new Set([
  endpoint(settings.host, settings.port),
  ...aliases.map(address => {
    const { host, port } = parse(configSchema, { ...defaultSettings, host: address, port: settings.port, enabled: false, version: 1 });
    return endpoint(host, port);
  }),
]);
const state = resolve(".local-ldap");
await mkdir(state, { recursive: true });
const passwordFile = resolve(state, "initial-password.txt");
await writeFile(passwordFile, randomToken() + "\n", { flag: "wx", mode: 0o600 }).catch(error => {
  if (error.code !== "EEXIST") throw error;
});
const recoveryPassword = (await readFile(passwordFile, "utf8")).trim();
const { db, close } = await previewDatabase();
try {
  await bootstrap(db, { recoveryUsername: "ldap-test", recoveryPassword });
  await db.directoryConfig.update({ where: { id: 1 }, data: { enabled, version, settings } });
  const server = createApp(db, {
    key: randomBytes(32), basePath: "/innovault-ldap", publicOrigin: "http://127.0.0.1:3002",
    allowedDirectoryEndpoints, ldapTestOnly: true,
  }).listen(4102, "127.0.0.1", () => console.log("Gerçek LDAP test API’si yerel port 4102’de hazır."));
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.once(signal, () => server.close(() => { void close(); }));
  }
} catch (error) {
  await close();
  throw error;
}
