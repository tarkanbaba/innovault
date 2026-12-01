import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { decrypt } from "../src/crypto.js";
import { previewDatabase, previewDirectory, previewEndpoints, previewLocalPassword, previewRecovery, seedPreview } from "../src/preview-data.js";
import type { SecurityEvent } from "../src/security-log.js";

test("kayıt çoğaltma: yazma yetkisi, yeni şifreleme bağlamı, kaynak bütünlüğü ve sürüm kontrolü", { timeout: 120000 }, async () => {
  const { db, close } = await previewDatabase();
  const key = randomBytes(32);
  const origin = "http://127.0.0.1:3000";
  const events: SecurityEvent[] = [];
  let server: ReturnType<ReturnType<typeof createApp>["listen"]> | undefined;
  try {
    await seedPreview(db, key);
    const writerUser = await db.user.findUniqueOrThrow({ where: { username: "ece.yilmaz" } });
    await db.grant.update({ where: { vaultId_userId: { vaultId: "veritabani", userId: writerUser.id } }, data: { level: "WRITE" } });
    server = createApp(db, {
      key, basePath: "/duplicate-test", publicOrigin: origin, allowedDirectoryEndpoints: previewEndpoints,
      securityLog: { write: event => events.push(event), flush: async () => {}, close: async () => {} },
    }, previewDirectory).listen(0, "127.0.0.1");
    await once(server, "listening");
    const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/duplicate-test/api/v1`;
    type Agent = { cookie?: string; csrf?: string };
    async function request(agent: Agent, path: string, method = "GET", data?: unknown, expected = 200) {
      const response = await fetch(root + path, { method, headers: {
        Origin: origin, "X-Kasa-Request": "1", ...(agent.cookie && { Cookie: agent.cookie }), ...(agent.csrf && { "X-Kasa-CSRF": agent.csrf }),
        ...(data !== undefined && { "Content-Type": "application/json" }),
      }, body: data === undefined ? undefined : JSON.stringify(data) });
      const result = response.status === 204 ? undefined : await response.json();
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
      return { result, response };
    }
    async function login(username: string, password: string): Promise<Agent> {
      const { result, response } = await request({}, "/auth/login", "POST", { username, password });
      return { csrf: result.csrf, cookie: response.headers.get("set-cookie")!.split(";")[0] };
    }
    const writer = await login("ece.yilmaz", previewLocalPassword);
    const reader = await login("deniz.kaya", previewLocalPassword);
    const unscopedAdmin = await login("mert.aydin", previewLocalPassword);
    const recovery = await login(previewRecovery.recoveryUsername, previewRecovery.recoveryPassword);
    const path = "/vaults/veritabani/entries/finans-oracle";
    const source = await db.entry.findUniqueOrThrow({ where: { id: "finans-oracle" } });
    const sourceSecrets = JSON.parse(decrypt(source.ciphertext, "entry:veritabani:finans-oracle", key));
    const draft = { title: "Finans ikinci hesap", kind: source.kind, environment: "Test", username: "svc_second", tags: ["kopya"], version: source.version, secrets: {}, removed: [] };
    const initialCount = await db.entry.count();
    await request({}, path + "/duplicate", "POST", draft, 401);
    await request({ cookie: writer.cookie }, path + "/duplicate", "POST", draft, 403);
    await request(reader, path + "/duplicate", "POST", draft, 403);
    await request(unscopedAdmin, path + "/duplicate", "POST", draft, 404);
    await request(writer, "/vaults/uygulamalar/entries/finans-oracle/duplicate", "POST", draft, 404);
    await request(writer, path + "/duplicate", "POST", { ...draft, version: 0 }, 409);
    await request(writer, path + "/duplicate", "POST", { ...draft, vaultId: "uygulamalar" }, 400);
    assert.equal(await db.entry.count(), initialCount);
    const created = (await request(writer, path + "/duplicate", "POST", draft, 201)).result;
    assert.notEqual(created.id, source.id);
    assert.equal(created.version, 1);
    assert.equal(created.archived, false);
    assert.equal(created.vault, source.vaultId);
    assert.equal(created.username, draft.username);
    assert.ok(!("ciphertext" in created) && !("values" in created));
    assert.ok(!JSON.stringify(created).includes(sourceSecrets.password));
    const clone = await db.entry.findUniqueOrThrow({ where: { id: created.id } });
    assert.equal(clone.updatedById, writerUser.id);
    assert.notEqual(clone.ciphertext, source.ciphertext);
    assert.deepEqual(JSON.parse(decrypt(clone.ciphertext, `entry:${clone.vaultId}:${clone.id}`, key)), sourceSecrets);
    assert.throws(() => decrypt(clone.ciphertext, "entry:veritabani:finans-oracle", key));
    const detail = (await request(writer, `/vaults/veritabani/entries/${clone.id}`)).result;
    assert.equal(detail.values.host, sourceSecrets.host);
    assert.equal(detail.values.port, sourceSecrets.port);
    assert.equal(detail.values.service, sourceSecrets.service);
    assert.equal(detail.values.tns, sourceSecrets.tns);
    assert.ok(!("password" in detail.values));
    assert.deepEqual(await db.entry.findUniqueOrThrow({ where: { id: source.id } }), source);
    const changedPassword = "Yeni-Hesap-Sifresi-2026!";
    const overridden = (await request(writer, path + "/duplicate", "POST", {
      ...draft, title: "Başka veritabanı", username: "another_user", secrets: { password: changedPassword, service: "SECONDDB" }, removed: ["tns", "notes"],
    }, 201)).result;
    const changed = await db.entry.findUniqueOrThrow({ where: { id: overridden.id } });
    const changedSecrets = JSON.parse(decrypt(changed.ciphertext, `entry:${changed.vaultId}:${changed.id}`, key));
    assert.equal(changedSecrets.password, changedPassword);
    assert.equal(changedSecrets.host, sourceSecrets.host);
    assert.equal(changedSecrets.service, "SECONDDB");
    assert.ok(!("tns" in changedSecrets) && !("notes" in changedSecrets));
    assert.deepEqual(await db.entry.findUniqueOrThrow({ where: { id: source.id } }), source);
    const count = await db.entry.count();
    await request(writer, path + "/duplicate", "POST", { ...draft, secrets: { port: "99999" } }, 400);
    await request(writer, `/vaults/veritabani/entries/${clone.id}/archive`, "PATCH", { archived: true, version: 1 }, 204);
    await request(writer, `/vaults/veritabani/entries/${clone.id}/duplicate`, "POST", { ...draft, version: 2 }, 409);
    await request(writer, `/vaults/veritabani/entries/${changed.id}`, "PATCH", { ...draft, title: changed.title, username: changed.username, version: 1 }, 200);
    await request(writer, `/vaults/veritabani/entries/${changed.id}/duplicate`, "POST", { ...draft, version: 1 }, 409);
    await db.grant.delete({ where: { vaultId_userId: { vaultId: "veritabani", userId: writerUser.id } } });
    await request(writer, path + "/duplicate", "POST", draft, 404);
    assert.equal(await db.entry.count(), count);
    const superadminCopy = (await request(recovery, path + "/duplicate", "POST", { ...draft, title: "Yönetici kopyası" }, 201)).result;
    assert.notEqual(superadminCopy.id, source.id);
    assert.ok(events.some(event => event.event === "entry.duplicate" && event.outcome === "success" && event.targetId === clone.id));
    assert.ok(events.some(event => event.event === "entry.duplicate" && event.outcome === "failure" && event.status === 403));
    assert.ok(!JSON.stringify(events).includes(changedPassword) && !JSON.stringify(events).includes(sourceSecrets.password));
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await close();
  }
});
