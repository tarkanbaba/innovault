import { readFileSync } from "node:fs";
import { createApp } from "./app.js";
import { bootstrap, connect, environment, verifyStoredKey } from "./runtime.js";
import { createSecurityLog } from "./security-log.js";

const { url, host, port, config, securityLogDirectory } = environment();
const securityLog = await createSecurityLog(securityLogDirectory);
const db = connect(url);
const file = process.env.RECOVERY_PASSWORD_FILE;
await bootstrap(db, {
  recoveryUsername: process.env.RECOVERY_USERNAME,
  recoveryPassword: file ? () => readFileSync(file, "utf8").replace(/\r?\n$/, "") : process.env.RECOVERY_PASSWORD,
});
await verifyStoredKey(db, config.key);
const server = createApp(db, { ...config, securityLog }).listen(port, host, () => console.log(`InnoVault API: http://${host}:${port}${config.basePath}/api/v1`));
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => server.close(() => { void Promise.all([db.$disconnect(), securityLog.close()]); }));
}
