import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { previewBindPassword, previewDatabase, previewDirectory, previewDirectoryPassword, previewEndpoints, previewLocalPassword, previewRecovery, seedPreview } from "../src/preview-data.js";
import { backupCsv, decryptBackup, encryptBackup, parseBackupCsv, validateBackup, type PersonalBackup } from "../../client/lib/personal-backup.js";
import { verifyStoredKey } from "../src/runtime.js";

test("kişisel kasa yalnızca sahibine açık; aktarım atomik ve kimlik moduna bağlı", { timeout: 120000 }, async () => {
  const { db, close } = await previewDatabase();
  const key = randomBytes(32);
  const origin = "http://127.0.0.1:3000";
  let directoryDisabled = false;
  const directory = { ...previewDirectory, find: async (...args: Parameters<typeof previewDirectory.find>) => {
    const candidate = await previewDirectory.find(...args);
    return candidate ? { ...candidate, disabled: directoryDisabled || candidate.disabled } : undefined;
  } };
  let server: ReturnType<ReturnType<typeof createApp>["listen"]> | undefined;
  try {
    await seedPreview(db, key);
    server = createApp(db, { key, basePath: "/personal-test", publicOrigin: origin, allowedDirectoryEndpoints: previewEndpoints }, directory).listen(0, "127.0.0.1");
    await once(server, "listening");
    const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/personal-test/api/v1`;
    type Agent = { cookie?: string; csrf?: string; id?: string };
    async function request(agent: Agent, path: string, expected = 200, method = "GET", data?: unknown) {
      const response = await fetch(root + path, { method, headers: { origin, "X-Kasa-Request": "1", ...(agent.cookie && { cookie: agent.cookie }), ...(agent.csrf && { "X-Kasa-CSRF": agent.csrf }), ...(data !== undefined && { "Content-Type": "application/json" }) }, body: data === undefined ? undefined : JSON.stringify(data) });
      const result = response.status === 204 ? undefined : await response.json();
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(result)}`);
      return { result, cookie: response.headers.get("set-cookie")?.split(";")[0] };
    }
    async function login(username: string, password: string): Promise<Agent> {
      const { result, cookie } = await request({}, "/auth/login", 200, "POST", { username, password });
      return { cookie, csrf: result.csrf, id: result.user.id };
    }
    const owner = await login("ece.yilmaz", previewLocalPassword);
    const other = await login("deniz.kaya", previewLocalPassword);
    const admin = await login(previewRecovery.recoveryUsername, previewRecovery.recoveryPassword);
    const draft = { title: "Kişisel hesap", kind: "Hesap / Parola", username: "bireysel@example.test", tags: ["şahsi"], secrets: { password: "1", url: "example.test/login", notes: "Türkçe not\nİkinci satır" }, version: 0, removed: [] };
    await request({}, "/personal/entries", 401);
    await request({ cookie: owner.cookie }, "/personal/entries", 403, "POST", draft);
    const created = (await request(owner, "/personal/entries", 201, "POST", draft)).result;
    const path = `/personal/entries/${created.id}`;
    const stored = await db.personalEntry.findUniqueOrThrow({ where: { id: created.id } });
    await verifyStoredKey(db, key);
    await assert.rejects(verifyStoredKey(db, randomBytes(32)), /Anahtar mevcut şifreli/);
    assert.equal(stored.ownerId, owner.id);
    assert.ok(!stored.ciphertext.includes("Türkçe"));
    const listed = (await request(owner, "/personal/entries")).result;
    assert.equal(listed.length, 1);
    assert.ok(!("ciphertext" in listed[0]) && !("ownerId" in listed[0]) && !("username" in listed[0]));
    const detail = (await request(owner, path)).result;
    assert.equal(detail.values.url, "https://example.test/login");
    assert.ok(!("password" in detail.values) && !("ciphertext" in detail));
    assert.equal((await request(owner, `${path}/secrets/password/reveal`, 200, "POST")).result.value, "1");
    for (const stranger of [other, admin]) {
      assert.deepEqual((await request(stranger, "/personal/entries")).result, []);
      await request(stranger, path, 404);
      await request(stranger, path, 404, "PATCH", { ...draft, version: 1 });
      await request(stranger, path, 404, "DELETE", { version: 1 });
      await request(stranger, `${path}/archive`, 404, "PATCH", { version: 1, archived: true });
      await request(stranger, `${path}/secrets/password/copy`, 404, "POST");
      await request(stranger, "/personal/export", 404, "POST", { ids: [created.id] });
      assert.ok(!(await request(stranger, "/entries")).result.some((item: { id: string }) => item.id === created.id));
    }
    await request(admin, `/vaults/personal/entries/${created.id}`, 404);
    await request(admin, `/vaults/personal/entries/${created.id}`, 404, "DELETE", { version: 1 });
    await request(owner, path, 409, "PATCH", { ...draft, version: 2 });
    await request(owner, path, 200, "PATCH", { ...draft, title: "Güncel kişisel hesap", version: 1, secrets: { password: "", notes: "" }, removed: ["url", "notes"] });
    assert.equal((await request(owner, `${path}/secrets/password/reveal`, 200, "POST")).result.value, "1");
    assert.deepEqual((await request(owner, path)).result.values, {});
    await request(owner, `${path}/archive`, 204, "PATCH", { version: 2, archived: true });
    await request(owner, path, 409, "PATCH", { ...draft, version: 3 });
    const backup = (await request(owner, "/personal/export", 200, "POST", {})).result;
    assert.equal(backup.entries.length, 1);
    assert.equal(backup.entries[0].archived, true);
    assert.equal(backup.entries[0].secrets.password, "1");
    assert.ok(!("id" in backup.entries[0]) && !("ownerId" in backup.entries[0]));
    await request(other, "/personal/import", 400, "POST", { ...backup, entries: [...backup.entries, { ...backup.entries[0], secrets: {} }] });
    assert.equal(await db.personalEntry.count({ where: { ownerId: other.id } }), 0);
    await request(other, "/personal/import", 400, "POST", { ...backup, ownerId: owner.id });
    await request(other, "/personal/import", 201, "POST", backup);
    const copy = (await request(other, "/personal/entries")).result[0];
    assert.notEqual(copy.id, created.id);
    assert.equal((await request(other, `/personal/entries/${copy.id}/secrets/password/reveal`, 200, "POST")).result.value, "1");
    await request(owner, `/personal/entries/${copy.id}`, 404);
    const largeBackup = { ...backup, entries: Array.from({ length: 10 }, () => ({ title: "Not", kind: "Güvenli not", tags: [], archived: false, secrets: { notes: "a".repeat(9000) } })) };
    await request(owner, "/personal/import", 201, "POST", largeBackup);
    await request(owner, path, 409, "DELETE", { version: 2 });
    await request(owner, path, 204, "DELETE", { version: 3 });
    assert.equal(await db.personalEntry.count({ where: { id: created.id } }), 0);
    const beforeMode = await db.personalEntry.count({ where: { ownerId: owner.id } });
    await db.directoryConfig.update({ where: { id: 1 }, data: { enabled: true, version: { increment: 1 } } });
    await request(owner, "/personal/entries", 401);
    await request(other, "/personal/export", 401, "POST", {});
    await db.directoryConfig.update({ where: { id: 1 }, data: { enabled: false, version: { increment: 1 } } });
    const again = await login("ece.yilmaz", previewLocalPassword);
    assert.equal((await request(again, "/personal/entries")).result.length, beforeMode);
    await db.user.update({ where: { id: owner.id }, data: { active: false } });
    await request(again, "/personal/entries", 401);
    assert.equal(await db.personalEntry.count({ where: { ownerId: owner.id } }), beforeMode);
    const policy = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    const ldapSettings = { ...(policy.settings as object), version: policy.version, enabled: true, bindPassword: previewBindPassword };
    const enabled = (await request(admin, "/admin/ldap", 200, "PUT", ldapSettings)).result;
    await request(admin, "/admin/users/directory", 201, "POST", { username: "selin.aras", directoryId: "ad:00000000000000000000000000000001", role: "MEMBER", grants: [] });
    const ldapUser = await login("selin.aras", previewDirectoryPassword);
    assert.deepEqual((await request(ldapUser, "/vaults")).result, []);
    const ldapEntry = (await request(ldapUser, "/personal/entries", 201, "POST", { ...draft, username: undefined, title: "LDAP kişisel kayıt" })).result;
    await request(admin, `/personal/entries/${ldapEntry.id}`, 404);
    const disabled = (await request(admin, "/admin/ldap", 200, "PUT", { ...ldapSettings, version: enabled.version, enabled: false, bindPassword: "" })).result;
    await request(ldapUser, "/personal/export", 401, "POST", {});
    assert.equal(await db.personalEntry.count({ where: { ownerId: ldapUser.id } }), 1);
    await request(admin, "/admin/ldap", 200, "PUT", { ...ldapSettings, version: disabled.version });
    const ldapAgain = await login("selin.aras", previewDirectoryPassword);
    assert.equal((await request(ldapAgain, "/personal/entries")).result.length, 1);
    directoryDisabled = true;
    await db.session.updateMany({ where: { userId: ldapUser.id }, data: { directoryVerifiedAt: new Date(0) } });
    await request(ldapAgain, "/personal/entries", 401);
    assert.equal(await db.personalEntry.count({ where: { ownerId: ldapUser.id } }), 1);
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await close();
  }
});

test("kişisel yedek şifrelemesi, yanlış parola, değiştirilmiş dosya ve CSV kayıpsız dönüş", async () => {
  const backup: PersonalBackup = { format: "innovault.personal", version: 1, exportedAt: new Date().toISOString(), entries: [
    { title: '=HYPERLINK("https://example.test")', kind: "Hesap / Parola", username: "'@özel", archived: true, tags: ["etiket,1", "Türkçe"], secrets: { password: "=SUM(1,2)", notes: 'Satır 1\r\n"Satır 2", virgül 🗝️', url: "https://example.test" } },
    { title: "Güvenli not", kind: "Güvenli not", tags: [], archived: false, secrets: { notes: "'orijinal not" } },
  ] };
  const password = "Yedek-Parolasi-2026!";
  const encrypted = await encryptBackup(backup, password);
  assert.ok(!encrypted.includes("HYPERLINK") && !encrypted.includes("orijinal"));
  assert.notEqual(await encryptBackup(backup, password), encrypted);
  assert.deepEqual(await decryptBackup(JSON.parse(encrypted), password), backup);
  await assert.rejects(decryptBackup(JSON.parse(encrypted), "Yanlis-Parola!"), /açılamadı/);
  const altered = JSON.parse(encrypted);
  altered.cipher.data = (altered.cipher.data[0] === "A" ? "B" : "A") + altered.cipher.data.slice(1);
  await assert.rejects(decryptBackup(altered, password), /açılamadı/);
  const excessive = JSON.parse(encrypted); excessive.kdf.iterations = 1e12;
  await assert.rejects(decryptBackup(excessive, password));
  const csv = backupCsv(backup);
  assert.ok(csv.includes('"\'=HYPERLINK'));
  assert.deepEqual(parseBackupCsv(csv).entries, backup.entries);
  assert.throws(() => parseBackupCsv(csv + '\n"unfinished'));
  assert.throws(() => validateBackup({ ...backup, entries: [{ ...backup.entries[0], secrets: {} }] }));
});
