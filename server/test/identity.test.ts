import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { generateKeyPairSync } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { bootstrap } from "../src/runtime.js";
import { previewBindPassword, previewDatabase, previewDirectory, previewDirectoryPassword, previewEndpoints, previewLocalPassword, previewRecovery, seedPreview } from "../src/preview-data.js";

test("yerel ve dizin hesapları, doğrulanmış atamalar ve sunucu tarafı oturum iptali", { timeout: 120000 }, async () => {
  const origin = "http://127.0.0.1:3000";
  const { db, close } = await previewDatabase();
  const key = randomBytes(32);
  let server: ReturnType<ReturnType<typeof createApp>["listen"]> | undefined;
  try {
    await bootstrap(db, previewRecovery);
    server = createApp(db, { key, basePath: "/test-kasa", publicOrigin: origin, allowedDirectoryEndpoints: previewEndpoints }, previewDirectory).listen(0, "127.0.0.1");
    await once(server, "listening");
    const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/test-kasa/api/v1`;
    type Agent = { cookie?: string; csrf?: string };
    async function request(agent: Agent, path: string, expected = 200, method = "GET", data?: unknown, requestOrigin = origin) {
      const headers = {
        origin: requestOrigin, "X-Kasa-Request": "1",
        ...(agent.cookie && { cookie: agent.cookie }),
        ...(agent.csrf && { "X-Kasa-CSRF": agent.csrf }),
        ...(data !== undefined && { "content-type": "application/json" }),
      };
      const response = await fetch(root + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) });
      const payload = response.status === 204 ? undefined : await response.json();
      assert.equal(response.status, expected, `${method} ${path}: ${JSON.stringify(payload)}`);
      return { response, payload };
    }
    async function login(username: string, password: string, expected = 200) {
      const { response, payload } = await request({}, "/auth/login", expected, "POST", { username, password });
      const cookie = response.headers.get("Set-Cookie");
      if (expected === 200) {
        assert.ok(cookie?.includes("HttpOnly"));
        assert.ok(cookie?.includes("Path=/test-kasa"));
        assert.ok(cookie?.includes("SameSite=Lax"));
        assert.ok(payload.csrf);
      }
      return { cookie: cookie?.split(";")[0], csrf: payload.csrf, user: payload.user };
    }

    await request({}, "/admin/users", 401);
    const recovery = await login(previewRecovery.recoveryUsername, previewRecovery.recoveryPassword);
    assert.deepEqual((await request(recovery, "/vaults")).payload, []);
    assert.deepEqual((await request(recovery, "/admin/vault-managers")).payload, []);
    await request(recovery, "/admin/vaults", 409, "POST", { name: "Geçersiz yönetici", description: "", managerId: "00000000-0000-4000-8000-000000000000" });
    const firstVault = (await request(recovery, "/admin/vaults", 201, "POST", { name: "İlk kurulum", description: "" })).payload;
    assert.equal((await request(recovery, "/vaults")).payload[0].level, "MANAGE");
    await request(recovery, "/vaults/" + firstVault.id, 204, "DELETE");
    await seedPreview(db, key);
    const unscopedAdmin = await login("mert.aydin", previewLocalPassword);
    const reader = await login("deniz.kaya", previewLocalPassword);
    await request(unscopedAdmin, "/admin/ldap/recovery", 403, "PUT", { username: "yeni-kurtarma", currentPassword: previewLocalPassword });
    await request(reader, "/admin/users", 403);
    const { payload: managers } = await request(recovery, "/admin/vault-managers");
    assert.ok(managers.some((manager: { id: string }) => manager.id === reader.user.id));
    assert.ok(!managers.some((manager: { id: string }) => manager.id === recovery.user.id));
    const newVault = { name: "Örnek Kasa", description: "İlk yöneticisi atanan kasa", managerId: reader.user.id };
    await request(reader, "/admin/vaults", 403, "POST", newVault);
    await request(recovery, "/admin/vaults", 201, "POST", { name: "Süperadmin kasası", description: "" });
    const { payload: newVaultResult } = await request(recovery, "/admin/vaults", 201, "POST", newVault);
    await request(recovery, "/admin/vaults", 409, "POST", newVault);
    const vaultUpdate = { name: "Güncel kasa", description: "Düzenlenen açıklama", previous: { name: newVault.name, description: newVault.description } };
    await request(reader, "/vaults/veritabani", 403, "PATCH", vaultUpdate);
    await request(unscopedAdmin, `/vaults/${newVaultResult.id}`, 404, "PATCH", vaultUpdate);
    const renamedVault = (await request(reader, `/vaults/${newVaultResult.id}`, 200, "PATCH", vaultUpdate)).payload;
    assert.equal(renamedVault.name, vaultUpdate.name);
    assert.equal(renamedVault.description, vaultUpdate.description);
    assert.equal(renamedVault.level, "MANAGE");
    await request(reader, `/vaults/${newVaultResult.id}`, 409, "PATCH", vaultUpdate);
    await request(recovery, `/vaults/${newVaultResult.id}`, 409, "PATCH", { name: "Veritabanları", description: "", previous: { name: vaultUpdate.name, description: vaultUpdate.description } });
    const savedVault = await db.vault.findUniqueOrThrow({ where: { id: newVaultResult.id } });
    assert.equal(savedVault.name, vaultUpdate.name);
    assert.equal((await db.grant.findUniqueOrThrow({ where: { vaultId_userId: { vaultId: newVaultResult.id, userId: reader.user.id } } })).level, "MANAGE");
    assert.ok((await request(recovery, "/vaults")).payload.some((vault: { id: string }) => vault.id === newVaultResult.id));
    assert.equal((await request(reader, "/vaults")).payload.find((vault: { id: string }) => vault.id === newVaultResult.id).level, "MANAGE");
    await request(recovery, "/admin/ldap", 403, "PUT", {}, "http://another.test");
    await request({ cookie: recovery.cookie }, "/admin/ldap", 403, "PUT", {});
    const { payload: visible } = await request(reader, "/entries");
    assert.ok(visible.length);
    assert.ok(visible.every((entry: Record<string, unknown>) => entry.vault === "veritabani" && !("values" in entry) && !("ciphertext" in entry)));
    await request(reader, "/vaults/uygulamalar/entries/harbor", 404);
    await request(reader, "/vaults/uygulamalar/entries/harbor/secrets/password/reveal", 404, "POST");
    const { payload: entry } = await request(reader, "/vaults/veritabani/entries/finans-oracle");
    assert.equal(entry.username, "svc_finans_ops");
    assert.equal(entry.values.host, "oracle-prod.kurum.example");
    assert.ok(!Object.hasOwn(entry.values, "password"));
    assert.ok(!JSON.stringify(entry).includes("Ornek-Kasa-2026!"));
    const { payload: revealed } = await request(reader, "/vaults/veritabani/entries/finans-oracle/secrets/password/reveal", 200, "POST");
    assert.equal(revealed.value, "Ornek-Kasa-2026!");
    const local = { firstName: "Ayşe", lastName: "Demir", username: "AYSE.DEMIR", role: "MEMBER", password: "Ornek-Ilk-Sifre-2026!", mustChangePassword: true, grants: [{ vaultId: "veritabani", level: "READ" }] };
    await request(unscopedAdmin, "/admin/users/local", 403, "POST", local);
    assert.equal(await db.user.count({ where: { username: "ayse.demir" } }), 0);
    const { payload: created } = await request(recovery, "/admin/users/local", 201, "POST", local);
    await request(recovery, "/admin/users/local", 409, "POST", local);
    const first = await login("ayse.demir", local.password);
    assert.equal(first.user.mustChangePassword, true);
    await request(first, "/vaults", 403);
    const changed = "Ornek-Degisen-Sifre-2026!";
    const rotated = await request(first, "/auth/password", 200, "POST", { currentPassword: local.password, newPassword: changed });
    await request(first, "/auth/session", 401);
    const localSession = { cookie: rotated.response.headers.get("Set-Cookie")?.split(";")[0], csrf: rotated.payload.csrf };
    await request(localSession, "/vaults");

    const { payload: before } = await request(recovery, "/admin/ldap");
    const { bindPasswordPresent, recoveryUsername, ...settings } = before;
    assert.equal(bindPasswordPresent, false);
    assert.equal(recoveryUsername, "kurtarma");
    const { payload: tested } = await request(recovery, "/admin/ldap/test", 200, "POST", { ...settings, host: "ldaps://erisilemez.kurum.example:636", bindPassword: previewBindPassword });
    assert.equal(tested.endpoint, "secondary");
    const { payload: untouched } = await request(recovery, "/admin/ldap");
    assert.deepEqual(untouched, before);
    await request(recovery, "/admin/ldap/test", 400, "POST", { ...settings, host: "not-allowed.example", bindPassword: previewBindPassword });
    const { payload: enabled } = await request(recovery, "/admin/ldap", 200, "PUT", { ...settings, enabled: true, bindPassword: previewBindPassword });
    assert.equal(enabled.bindPasswordPresent, true);
    assert.ok(!JSON.stringify(enabled).includes(previewBindPassword));
    const stored = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    assert.match(stored.bindCiphertext ?? "", /^v1\./);
    assert.ok(!stored.bindCiphertext?.includes(previewBindPassword));
    await request(localSession, "/auth/session", 401);
    await request(unscopedAdmin, "/auth/session", 401);
    await request(recovery, "/auth/session");
    await login("deniz.kaya", previewLocalPassword, 401);
    await login("selin.aras", previewDirectoryPassword, 401);

    const { payload: matching } = await request(recovery, "/admin/directory?q=Selin");
    const candidate = matching[0];
    assert.equal(candidate.username, "selin.aras");
    assert.equal(candidate.department, "Platform");
    const directoryUser = { username: candidate.username, directoryId: candidate.id, role: "MEMBER", grants: [{ vaultId: "veritabani", level: "WRITE" }] };
    await request(recovery, "/admin/users/directory", 409, "POST", { ...directoryUser, directoryId: "invalid" });
    const { payload: invited } = await request(recovery, "/admin/users/directory", 201, "POST", directoryUser);
    await request(recovery, "/admin/users/directory", 409, "POST", directoryUser);
    assert.equal((await db.user.findUniqueOrThrow({ where: { id: invited.id } })).passwordHash, null);
    for (const [query, expected] of [["deniz", "dormant"], ["kurtarma", "protected"], ["selin", "active"]]) {
      const { payload } = await request(recovery, `/admin/directory?q=${query}`);
      assert.equal(payload[0].conflict, expected);
    }
    const { payload: disabled } = await request(recovery, "/admin/directory?q=Beril");
    assert.equal(disabled[0].disabled, true);
    const ad = await login("selin.aras", previewDirectoryPassword);
    const serverInput = {
      title: "Sunucu testi", kind: "Sunucu hesabı", environment: "Test", username: "root", tags: [], version: 0, removed: [],
      secrets: { host: "172.16.0.20", password: "fixture-server-password" },
    };
    const { payload: serverEntry } = await request(ad, "/vaults/veritabani/entries", 201, "POST", serverInput);
    const serverBase = `/vaults/veritabani/entries/${serverEntry.id}`;
    assert.equal((await request(ad, serverBase + "/secrets/port/copy", 200, "POST")).payload.value, "22");
    await request(ad, serverBase, 200, "PATCH", { ...serverInput, version: 1, secrets: { port: "2222" } });
    assert.equal((await request(ad, serverBase + "/secrets/password/reveal", 200, "POST")).payload.value, "fixture-server-password");
    assert.equal((await request(ad, serverBase + "/secrets/port/reveal", 200, "POST")).payload.value, "2222");
    await request(ad, "/vaults/veritabani/entries", 400, "POST", { ...serverInput, secrets: { host: "172.16.0.20" } });
    await request(ad, "/vaults/veritabani/entries", 400, "POST", { ...serverInput, secrets: { ...serverInput.secrets, port: "65536" } });
    const legacyInput = { ...serverInput, kind: "Uygulama hesabı", secrets: { token: "fixture-legacy-token", url: "https://legacy.example/" } };
    const { payload: legacyEntry } = await request(ad, "/vaults/veritabani/entries", 201, "POST", legacyInput);
    await request(ad, `/vaults/veritabani/entries/${legacyEntry.id}`, 200, "PATCH", { ...legacyInput, version: 1, secrets: { notes: "Güncel açıklama" } });
    assert.equal((await request(ad, `/vaults/veritabani/entries/${legacyEntry.id}/secrets/token/reveal`, 200, "POST")).payload.value, "fixture-legacy-token");
    const webInput = {
      title: "Web testi", kind: "Web erişimi", environment: "Test", username: "web-user", tags: [], version: 0, removed: [],
      secrets: { protocol: "http", host: "10.0.0.10", port: "8080", path: "/portal/login", password: "web-secret" },
    };
    const { payload: webEntry } = await request(ad, "/vaults/veritabani/entries", 201, "POST", webInput);
    const webBase = `/vaults/veritabani/entries/${webEntry.id}`;
    const webDetail = (await request(ad, webBase)).payload;
    assert.equal(webDetail.values.url, "http://10.0.0.10:8080/portal/login");
    assert.equal(webDetail.values.port, "8080");
    assert.ok(!Object.hasOwn(webDetail.values, "password"));
    assert.ok(!JSON.stringify(webDetail).includes("web-secret"));
    assert.ok((await request(ad, "/entries")).payload.every((row: Record<string, unknown>) => !("values" in row)));
    assert.ok(!JSON.stringify(webEntry).includes("web-secret"));
    assert.equal((await request(ad, webBase + "/secrets/url/copy", 200, "POST")).payload.value, "http://10.0.0.10:8080/portal/login");
    const { payload: webEdited } = await request(ad, webBase, 200, "PATCH", { ...webInput, version: 1, secrets: { protocol: "https" } });
    assert.equal(webEdited.version, 2);
    assert.equal((await request(ad, webBase + "/secrets/url/reveal", 200, "POST")).payload.value, "https://10.0.0.10:8080/portal/login");
    assert.equal((await request(ad, webBase + "/secrets/password/reveal", 200, "POST")).payload.value, "web-secret");
    await request(ad, "/vaults/veritabani/entries", 400, "POST", { ...webInput, secrets: { ...webInput.secrets, port: "99999" } });
    await request(ad, "/vaults/veritabani/entries", 400, "POST", { ...webInput, secrets: { ...webInput.secrets, host: "https://wrong.example" } });
    const { privateKey } = generateKeyPairSync("ed25519", { privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    const sshInput = {
      title: "SSH testi", kind: "SSH anahtarı", environment: "Test", username: "deploy", tags: [], version: 0, removed: [],
      secrets: { host: "ssh.example", privateKey, passphrase: "fixture-passphrase" },
    };
    const { payload: sshEntry } = await request(ad, "/vaults/veritabani/entries", 201, "POST", sshInput);
    const sshBase = `/vaults/veritabani/entries/${sshEntry.id}`;
    const sshDetail = (await request(ad, sshBase)).payload;
    assert.equal(sshDetail.values.host, "ssh.example");
    assert.ok(!Object.hasOwn(sshDetail.values, "privateKey"));
    assert.ok(!Object.hasOwn(sshDetail.values, "passphrase"));
    assert.ok(!JSON.stringify(sshDetail).includes(privateKey));
    assert.ok(!JSON.stringify(sshDetail).includes("fixture-passphrase"));
    assert.ok(!JSON.stringify(sshEntry).includes(privateKey));
    assert.equal((await request(ad, sshBase + "/secrets/privateKey/reveal", 200, "POST")).payload.value, privateKey);
    assert.equal((await request(ad, sshBase + "/secrets/port/reveal", 200, "POST")).payload.value, "22");
    await request(ad, sshBase, 200, "PATCH", { ...sshInput, version: 1, secrets: { notes: "Güncel not" } });
    assert.equal((await request(ad, sshBase + "/secrets/privateKey/copy", 200, "POST")).payload.value, privateKey);
    await request(ad, "/vaults/veritabani/entries", 400, "POST", { ...sshInput, secrets: { host: "ssh.example" } });
    const edit = { title: "Deneme notu", kind: "Güvenli not", environment: "Test", tags: [], version: 0, secrets: { notes: "Sentetik içerik." }, removed: [] };
    await request(ad, "/vaults/veritabani/entries", 201, "POST", edit);
    let users = (await request(recovery, "/admin/users")).payload.users;
    const selin = users.find((user: { id: string }) => user.id === invited.id);
    assert.equal(users.find((user: { id: string }) => user.id === created.id).status, "dormant");
    await request(recovery, `/admin/users/${selin.id}`, 400, "PATCH", { version: selin.version, role: selin.role, active: true, grants: [], firstName: "Değiştirilemez" });
    await request(recovery, `/admin/users/${selin.id}`, 204, "PATCH", { version: selin.version, role: selin.role, active: true, grants: [{ vaultId: "veritabani", level: "READ" }] });
    await request(ad, "/vaults/veritabani/entries", 403, "POST", edit);
    await request(recovery, `/admin/users/${selin.id}`, 204, "PATCH", { version: selin.version + 1, role: selin.role, active: false, grants: [] });
    await request(ad, "/auth/session", 401);
    await login("selin.aras", previewDirectoryPassword, 401);
    const { payload: inactiveMatch } = await request(recovery, "/admin/directory?q=Selin");
    assert.equal(inactiveMatch[0].conflict, "inactive");
    users = (await request(recovery, "/admin/users")).payload.users;
    assert.equal(users.find((user: { id: string }) => user.id === selin.id).status, "inactive");
    await request(recovery, `/admin/users/${recovery.user.id}`, 403, "PATCH", { version: 1, role: "MEMBER", active: false, grants: [] });

    const { payload: another } = await request(recovery, "/admin/directory?q=Emre");
    await request(recovery, "/admin/users/directory", 201, "POST", { username: another[0].username, directoryId: another[0].id, role: "MEMBER", grants: [] });
    const directorySession = await login("emre.demir", previewDirectoryPassword);
    assert.deepEqual((await request(directorySession, "/vaults")).payload, []);
    await request(directorySession, "/auth/session");
    const { version } = enabled;
    await request(recovery, "/admin/ldap", 200, "PUT", { ...settings, version, enabled: false, bindPassword: "" });
    await request(directorySession, "/auth/session", 401);
    const { payload: dormant } = await request(recovery, "/admin/users");
    assert.equal(dormant.users.find((user: { username: string }) => user.username === "emre.demir").status, "dormant");
    const persisted = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    assert.equal(persisted.bindCiphertext, stored.bindCiphertext);
    assert.equal(persisted.enabled, false);
    assert.deepEqual(persisted.settings, stored.settings);
    const again = await login("ayse.demir", changed);
    const { payload: assigned } = await request(again, "/vaults");
    assert.equal(assigned[0].level, "READ");
    const temp = "Ornek-Gecici-2026!";
    await request(recovery, `/admin/users/${created.id}/reset-password`, 204, "POST", { temporaryPassword: temp });
    await request(again, "/auth/session", 401);
    const reset = await login("ayse.demir", temp);
    assert.equal(reset.user.mustChangePassword, true);
    await request(recovery, "/admin/audit", 404);
    const olderRecovery = await login(previewRecovery.recoveryUsername, previewRecovery.recoveryPassword);
    await request(recovery, "/admin/ldap/recovery", 409, "PUT", { username: "deniz.kaya", currentPassword: previewRecovery.recoveryPassword });
    await request(recovery, "/admin/ldap/recovery", 200, "PUT", { username: "yeni-kurtarma", currentPassword: previewRecovery.recoveryPassword });
    await request(olderRecovery, "/auth/session", 401);
    const removable = (await request(recovery, "/admin/vaults", 201, "POST", { name: "Silme testi", description: "" })).payload;
    const record = (await request(recovery, "/vaults/"+removable.id+"/entries", 201, "POST", {
      title: "Silinecek", kind: "Güvenli not", environment: "Test", version: 0, tags: [], removed: [], secrets: { notes: "Sentetik test." }
    })).payload;
    await request(reader, "/vaults/"+removable.id, 401, "DELETE");
    const member = await login("deniz.kaya", previewLocalPassword);
    await request(member, "/vaults/"+removable.id, 403, "DELETE");
    const entryPath = "/vaults/"+removable.id+"/entries/"+record.id;
    await request(member, entryPath, 403, "DELETE", { version: 1 });
    await request(recovery, entryPath, 409, "DELETE", { version: 2 });
    await request(recovery, entryPath, 204, "DELETE", { version: 1 });
    assert.equal(await db.entry.count({ where: { id: record.id } }), 0);
    await request(recovery, "/vaults/"+removable.id+"/entries", 201, "POST", {
      title: "Kasa ile silinecek", kind: "Güvenli not", environment: "Test", version: 0, tags: [], removed: [], secrets: { notes: "Sentetik test." }
    });
    await request(recovery, "/vaults/"+removable.id, 204, "DELETE");
    assert.equal(await db.entry.count({ where: { vaultId: removable.id } }), 0);
    assert.equal(await db.grant.count({ where: { vaultId: removable.id } }), 0);
    assert.equal(await db.vault.count({ where: { id: removable.id } }), 0);
    const renamed = await login("yeni-kurtarma", previewRecovery.recoveryPassword);
    assert.equal(renamed.user.id, recovery.user.id);
    assert.equal(renamed.user.protected, true);
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await close();
  }
});
