import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { createApp } from "../src/app.js";
import { previewDatabase, seedPreview, previewEndpoints, previewDirectory, previewLocalPassword, previewRecovery } from "../src/preview-data.js";

test("kişisel favoriler ve güvenli kullanıcı kaldırma: yetki, sahiplik, geri alma ve ortak içerik bütünlüğü", { timeout: 120000 }, async () => {
  const { db, close } = await previewDatabase();
  let server: ReturnType<ReturnType<typeof createApp>["listen"]> | undefined;
  try {
    const key = randomBytes(32);
    await seedPreview(db, key);
    const origin = "http://127.0.0.1:3000";
    server = createApp(db, { key, basePath: "/ux-test", publicOrigin: origin, allowedDirectoryEndpoints: previewEndpoints }, previewDirectory).listen(0, "127.0.0.1");
    await once(server, "listening");
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/ux-test/api/v1`;
    type Actor = { cookie?: string; csrf?: string };
    async function request(actor: Actor, path: string, method = "GET", data?: unknown, status = 200) {
      const response = await fetch(base + path, { method, headers: { Origin: origin, "X-Kasa-Request": "1", ...(actor.cookie && { Cookie: actor.cookie }), ...(actor.csrf && { "X-Kasa-CSRF": actor.csrf }), ...(data !== undefined && { "Content-Type": "application/json" }) }, body: data === undefined ? undefined : JSON.stringify(data) });
      const body = response.status === 204 ? undefined : await response.json();
      assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(body)}`);
      return { body, response };
    }
    async function login(username: string, password = previewLocalPassword) {
      const { body, response } = await request({}, "/auth/login", "POST", { username, password });
      return { cookie: response.headers.get("set-cookie")!.split(";")[0], csrf: body.csrf };
    }
    const root = await login(previewRecovery.recoveryUsername, previewRecovery.recoveryPassword);
    const reader = await login("deniz.kaya");
    const admin = await login("mert.aydin");
    const readerUser = await db.user.findUniqueOrThrow({ where: { username: "deniz.kaya" } });
    const rootUser = await db.user.findUniqueOrThrow({ where: { recovery: true } });
    await request({}, "/favorites", "GET", undefined, 401);
    await request({ cookie: reader.cookie }, "/favorites/shared/finans-oracle", "PUT", { favorite: true }, 403);
    await request(reader, "/favorites/shared/finans-oracle", "PUT", { favorite: true }, 204);
    await request(reader, "/favorites/shared/finans-oracle", "PUT", { favorite: true }, 204);
    assert.equal(await db.favorite.count(), 1);
    assert.deepEqual((await request(root, "/favorites")).body, { shared: [], personal: [] });
    assert.deepEqual((await request(reader, "/favorites")).body, { shared: ["finans-oracle"], personal: [] });
    await request(admin, "/favorites/shared/finans-oracle", "PUT", { favorite: true }, 404);
    await request(reader, "/favorites/shared/harbor", "PUT", { favorite: true }, 404);
    await request(reader, "/favorites/unknown/finans-oracle", "PUT", { favorite: true }, 404);
    await request(reader, "/favorites/shared/finans-oracle", "PUT", { favorite: "yes" }, 400);
    const personal = (await request(reader, "/personal/entries", "POST", { title: "Kişisel deneme", kind: "Hesap / Parola", username: "sample", tags: [], secrets: { password: "test-only" }, removed: [], version: 0 }, 201)).body;
    await request(reader, `/favorites/personal/${personal.id}`, "PUT", { favorite: true }, 204);
    await request(root, `/favorites/personal/${personal.id}`, "PUT", { favorite: true }, 404);
    await request(admin, `/admin/users/${readerUser.id}/removal`, "GET", undefined, 403);
    await request(reader, `/admin/users/${readerUser.id}/removal`, "GET", undefined, 403);
    await request(root, `/admin/users/${rootUser.id}/removal`, "GET", undefined, 403);
    const impact = (await request(root, `/admin/users/${readerUser.id}/removal`)).body;
    assert.equal(impact.personalEntries, 1);
    assert.equal(impact.canRemove, false);
    const confirmation = { username: readerUser.username, version: readerUser.version };
    await request(admin, `/admin/users/${readerUser.id}`, "DELETE", confirmation, 403);
    await request(root, `/admin/users/${readerUser.id}`, "DELETE", confirmation, 409);
    assert.ok(await db.user.findUnique({ where: { id: readerUser.id } }));
    await request(reader, `/personal/entries/${personal.id}`, "DELETE", { version: 1 }, 204);
    assert.equal(await db.favorite.count({ where: { personalEntryId: personal.id } }), 0);
    await db.entry.update({ where: { id: "finans-oracle" }, data: { updatedById: readerUser.id } });
    const source = await db.entry.findUniqueOrThrow({ where: { id: "finans-oracle" } });
    const grant = await db.grant.findUniqueOrThrow({ where: { vaultId_userId: { vaultId: "veritabani", userId: readerUser.id } } });
    await db.grant.delete({ where: { vaultId_userId: { vaultId: grant.vaultId, userId: grant.userId } } });
    assert.deepEqual((await request(reader, "/favorites")).body.shared, []);
    await request(reader, "/favorites/shared/finans-oracle", "PUT", { favorite: true }, 404);
    await db.grant.create({ data: grant });
    await request(reader, "/favorites/shared/finans-oracle", "PUT", { favorite: false }, 204);
    assert.equal(await db.favorite.count(), 0);
    await request(root, `/admin/users/${rootUser.id}`, "DELETE", { username: rootUser.username, version: rootUser.version }, 403);
    await request(root, `/admin/users/${readerUser.id}`, "DELETE", { ...confirmation, username: "different" }, 409);
    await request(root, `/admin/users/${readerUser.id}`, "DELETE", { ...confirmation, version: readerUser.version + 1 }, 409);
    await request(root, `/admin/users/${readerUser.id}`, "DELETE", confirmation, 204);
    assert.equal(await db.user.findUnique({ where: { id: readerUser.id } }), null);
    assert.equal(await db.session.count({ where: { userId: readerUser.id } }), 0);
    assert.equal(await db.grant.count({ where: { userId: readerUser.id } }), 0);
    assert.deepEqual(await db.entry.findUniqueOrThrow({ where: { id: source.id } }), { ...source, updatedById: rootUser.id });
    await request(reader, "/auth/session", "GET", undefined, 401);
    await request(root, "/vaults/veritabani/entries/finans-oracle", "PATCH", { title: source.title, kind: source.kind, environment: source.environment, username: source.username, tags: source.tags, version: source.version, secrets: { port: "99999" }, removed: [] }, 400);
    const newInvalid = await request(root, "/vaults/veritabani/entries", "POST", { title: "Geçersiz port", kind: "Web erişimi", environment: "Test", username: "sample", tags: [], version: 0, secrets: { host: "example.com", password: "test-only", port: "99999" }, removed: [] }, 400);
    assert.ok(newInvalid.body.fields.port);
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await close();
  }
});
