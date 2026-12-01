import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, readdir, rm, stat, utimes, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { execFile } from "node:child_process";
import { test } from "node:test";
import express from "express";
import { backupMasterKey, readMasterKey, restoreMasterKey, sameMasterKey } from "../src/key-backup.js";
import { createSecurityLog, securityEvents, type SecurityEvent } from "../src/security-log.js";

test("anahtar yedeği doğrulanır; yanlış parola, değiştirme ve dosya üzerine yazma reddedilir", async () => {
  const key = randomBytes(32);
  const password = "Yedek-Test-Parolasi-2026!";
  const encoded = await backupMasterKey(key, password);
  assert.ok(!encoded.includes(key.toString("base64url")));
  assert.ok(sameMasterKey(key, await restoreMasterKey(encoded, password)));
  assert.notEqual(encoded, await backupMasterKey(key, password));
  await assert.rejects(restoreMasterKey(encoded, "Yanlis-Yedek-Parolasi!"));
  await assert.rejects(restoreMasterKey(JSON.stringify({ ...JSON.parse(encoded), kdf: "scrypt-N999999999-r8-p2" }), password));
  const altered = JSON.parse(encoded);
  altered.ciphertext = (altered.ciphertext[0] === "A" ? "B" : "A") + altered.ciphertext.slice(1);
  await assert.rejects(restoreMasterKey(JSON.stringify(altered), password));
  await assert.rejects(backupMasterKey(key, "kisa"));
  const directory = await mkdtemp(join(tmpdir(), "innovault-key-test-"));
  try {
    const source = join(directory, "key"), passFile = join(directory, "password"), backup = join(directory, "backup.innovault-key"), restored = join(directory, "restored-key");
    await writeFile(source, key.toString("base64url"), { mode: 0o600 });
    await writeFile(passFile, password, { mode: 0o600 });
    assert.ok(sameMasterKey(key, readMasterKey(source)));
    const run = (args: string[]) => promisify(execFile)(process.execPath, ["--import", "tsx", "src/key-backup-cli.ts", ...args], { env: { ...process.env, KASA_BACKUP_PASSWORD_FILE: passFile } });
    await run(["backup", source, backup]);
    await run(["verify", backup, source]);
    await run(["restore", backup, restored]);
    assert.ok(sameMasterKey(key, readMasterKey(restored)));
    await assert.rejects(run(["backup", source, backup]));
    await assert.rejects(run(["restore", backup, source]));
    assert.ok(sameMasterKey(key, readMasterKey(source)));
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("güvenlik logları boyut/adet/süre sınırını uygular; yalnız kendi arşivlerini temizler", async () => {
  const directory = await mkdtemp(join(tmpdir(), "innovault-log-test-"));
  let log: Awaited<ReturnType<typeof createSecurityLog>> | undefined;
  try {
    await writeFile(join(directory, "security-1-a.jsonl"), "eski");
    await utimes(join(directory, "security-1-a.jsonl"), new Date(0), new Date(0));
    await writeFile(join(directory, "unrelated.txt"), "koru");
    log = await createSecurityLog(directory, { maxBytes: 512, archives: 2 });
    assert.ok(!(await readdir(directory)).includes("security-1-a.jsonl"));
    for (let index = 0; index < 30; index++) log.write({ time: new Date().toISOString(), event: "auth.login", outcome: "failure", status: 401 });
    await log.flush();
    const names = (await readdir(directory)).filter(name => name.endsWith(".jsonl"));
    assert.equal(names.length, 3);
    for (const name of names) {
      assert.ok((await stat(join(directory, name))).size <= 512);
      for (const line of (await readFile(join(directory, name), "utf8")).trim().split("\n")) assert.equal(JSON.parse(line).event, "auth.login");
    }
    assert.equal(await readFile(join(directory, "unrelated.txt"), "utf8"), "koru");
    await log.close(); log = undefined;
    await utimes(join(directory, "security.jsonl"), new Date(0), new Date(0));
    log = await createSecurityLog(directory);
    assert.equal((await stat(join(directory, "security.jsonl"))).size, 0);
    assert.ok(!(await readdir(directory)).some(name => /^security-\d+-[a-f0-9]+\.jsonl$/.test(name) && name === "security-1-a.jsonl"));
  } finally { await log?.close(); await rm(directory, { recursive: true, force: true }); }
});

test("güvenlik olayları işlem sonucunu ve aktörü kaydeder; istek/yanıt sırlarını kaydetmez", async () => {
  const events: SecurityEvent[] = [];
  const app = express();
  app.use(securityEvents({ write: event => events.push(event), flush: async () => {}, close: async () => {} }));
  app.use(express.json());
  app.use((_req, res, next) => { res.locals.auth = { user: { id: "user-1", recovery: true } }; next(); });
  app.post("/auth/login", (_req, res) => res.status(401).json({ message: "reddedildi" }));
  app.put("/vaults/vault-1/access", (_req, res) => { res.locals.securityTargetId = "target-1"; res.sendStatus(204); });
  app.post("/personal/export", (_req, res) => res.json({ password: "response-secret" }));
  app.post("/vaults/vault-1/entries/entry-1/secrets/privateKey/reveal", (_req, res) => res.json({ value: "PRIVATE KEY SECRET" }));
  app.post("/personal/import", (_req, res) => res.sendStatus(400));
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (const [method, path] of [["POST", "/auth/login"], ["PUT", "/vaults/vault-1/access"], ["POST", "/personal/export"], ["POST", "/vaults/vault-1/entries/entry-1/secrets/privateKey/reveal"], ["POST", "/personal/import"]]) {
      const response = await fetch(root + path + "?password=query-secret", { method, headers: { "Content-Type": "application/json", Cookie: "session=cookie-secret", Authorization: "Bearer token-secret" }, body: JSON.stringify({ password: "request-secret", notes: "notes-secret", username: "person-secret" }) });
      await response.text();
    }
    assert.equal(events.length, 5);
    assert.equal(events[0].outcome, "failure");
    assert.equal(events[1].event, "vault.access_update");
    assert.equal(events[1].targetId, "target-1");
    assert.equal(events[1].vaultId, "vault-1");
    assert.equal(events[2].event, "personal.export");
    assert.equal(events[2].breakGlass, true);
    assert.equal(events[3].targetId, "entry-1");
    assert.equal(events[4].outcome, "failure");
    assert.ok(!/secret|PRIVATE KEY|person-secret|password=|Bearer/.test(JSON.stringify(events).replaceAll("secret_access", "access")));
  } finally { await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())); }
});
