import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import ExcelJS from "exceljs";
import { createApp } from "../src/app.js";
import { encrypt } from "../src/crypto.js";
import { previewDatabase, previewDirectory, previewEndpoints, previewLocalPassword, previewRecovery, seedPreview } from "../src/preview-data.js";
import type { SecurityEvent } from "../src/security-log.js";

test("Excel aktarımı: kasa yöneticisi yetkisi, kişisel sahiplik, gizli alan onayı, kayıt seçimi ve kayıpsız metin", { timeout: 120000 }, async () => {
  const { db, close } = await previewDatabase();
  const key = randomBytes(32);
  const events: SecurityEvent[] = [];
  let server: ReturnType<ReturnType<typeof createApp>["listen"]> | undefined;
  try {
    await seedPreview(db, key);
    const managerUser = await db.user.findUniqueOrThrow({ where: { username: "ece.yilmaz" } });
    const readerUser = await db.user.findUniqueOrThrow({ where: { username: "deniz.kaya" } });
    const origin = "http://127.0.0.1:3000";
    server = createApp(db, { key, basePath: "/xlsx-test", publicOrigin: origin, allowedDirectoryEndpoints: previewEndpoints,
      securityLog: { write: value => events.push(value), flush: async () => {}, close: async () => {} },
    }, previewDirectory).listen(0, "127.0.0.1");
    await once(server, "listening");
    const root = `http://127.0.0.1:${(server.address() as AddressInfo).port}/xlsx-test/api/v1`;
    type Actor = { cookie?: string; csrf?: string };
    async function request(actor: Actor, path: string, method = "GET", data?: unknown, status = 200) {
      const response = await fetch(root + path, { method, headers: { Origin: origin, "X-Kasa-Request": "1", ...(actor.cookie && { Cookie: actor.cookie }), ...(actor.csrf && { "X-Kasa-CSRF": actor.csrf }), ...(data !== undefined && { "Content-Type": "application/json" }) }, body: data === undefined ? undefined : JSON.stringify(data) });
      assert.equal(response.status, status, `${method} ${path}`);
      return response;
    }
    async function login(username: string, password = previewLocalPassword): Promise<Actor> {
      const response = await request({}, "/auth/login", "POST", { username, password });
      return { cookie: response.headers.get("set-cookie")!.split(";")[0], csrf: (await response.json()).csrf };
    }
    async function book(actor: Actor, path: string, input: unknown = {}) {
      const response = await request(actor, path, "POST", input);
      assert.equal(response.headers.get("content-type"), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      assert.ok(response.headers.get("content-disposition")?.endsWith('.xlsx"'));
      assert.equal(response.headers.get("cache-control"), "no-store");
      const result = new ExcelJS.Workbook();
      await result.xlsx.load(Buffer.from(await response.arrayBuffer()));
      for (const sheet of result.worksheets) {
        const headers = sheet.getRow(1).values as string[];
        assert.equal(headers.at(-1), "Notlar");
        assert.ok(!headers.some(header => ["Etiketler", "Durum", "Son güncelleme", "Güncelleyen"].includes(header)));
      }
      return result;
    }
    const text = (workbook: ExcelJS.Workbook) => JSON.stringify(workbook.worksheets.flatMap(sheet => sheet.getSheetValues()));
    const reader = await login("deniz.kaya");
    const manager = await login("ece.yilmaz");
    const admin = await login("mert.aydin");
    const recovery = await login(previewRecovery.recoveryUsername, previewRecovery.recoveryPassword);
    const exportPath = "/vaults/veritabani/export.xlsx";
    await request({}, exportPath, "POST", {}, 401);
    await request({ cookie: manager.cookie }, exportPath, "POST", {}, 403);
    await request(reader, exportPath, "POST", {}, 403);
    await request(manager, "/vaults/uygulamalar/export.xlsx", "POST", {}, 403); // WRITE cannot export.
    await request(admin, exportPath, "POST", {}, 404);
    await request(recovery, exportPath, "POST", { includeSecrets: true }, 400);
    await request(recovery, exportPath, "POST", { ids: [] }, 400);
    await request(recovery, exportPath, "POST", { ids: ["finans-oracle", "finans-oracle"] }, 400);
    await request(recovery, exportPath, "POST", { vaultId: "uygulamalar" }, 400);
    const privateKey = "-----BEGIN OPENSSH PRIVATE KEY-----\nAAAA-test-only-key\n-----END OPENSSH PRIVATE KEY-----";
    const fixtures = [
      { id: randomUUID(), title: '=HYPERLINK("https://example.invalid","örnek")', kind: "Web erişimi", archived: false, secrets: { host: "127.0.0.1", protocol: "https", port: "00443", url: "https://127.0.0.1", password: "=1+1", notes: "Türkçe: ıİşŞğĞüÜöÖçÇ\nİkinci satır" } },
      { id: randomUUID(), title: "SSH test", kind: "SSH anahtarı", archived: false, secrets: { host: "ssh.example", port: "00022", privateKey, passphrase: "fixture-key-passphrase", publicKey: "ssh-rsa AAAA test", fingerprint: "SHA256:test" } },
      { id: randomUUID(), title: "Arşiv notu", kind: "Güvenli not", archived: true, secrets: { notes: "fixture-archived-content" } },
    ];
    for (const entry of fixtures) await db.entry.create({ data: { id: entry.id, title: entry.title, kind: entry.kind, archived: entry.archived, environment: "Test", vaultId: "veritabani", username: "000123", tags: ["xlsx"], updatedById: managerUser.id, ciphertext: encrypt(JSON.stringify(entry.secrets), `entry:veritabani:${entry.id}`, key), fields: Object.keys(entry.secrets) } });
    const before = await db.entry.findMany({ orderBy: { id: "asc" } });
    const standard = await book(manager, exportPath);
    assert.deepEqual(standard.worksheets.map(sheet => sheet.name), ["Veritabanları", "Web erişimleri", "SSH anahtarları", "Güvenli notlar"]);
    assert.ok(!text(standard).includes("Ornek-Kasa-2026!") && !text(standard).includes(privateKey) && !text(standard).includes("fixture-key-passphrase") && !text(standard).includes("fixture-archived-content"));
    assert.ok(!text(standard).includes('"Şifre"') && !text(standard).includes('"Özel anahtar"'));
    assert.equal(standard.worksheets[0].views[0].state, "frozen");
    assert.ok(standard.worksheets[0].autoFilter);
    const web = standard.getWorksheet("Web erişimleri")!;
    assert.equal(web.getCell("A2").value, fixtures[0].title);
    assert.equal(web.getCell("A2").type, ExcelJS.ValueType.String);
    assert.equal(web.getCell("C2").value, "000123");
    assert.equal(web.getCell("C2").numFmt, "@");
    assert.ok(text(standard).includes("Türkçe: ıİşŞğĞüÜöÖçÇ\\nİkinci satır"));
    const selected = await book(manager, exportPath, { ids: [fixtures[0].id], includeSecrets: true, acknowledgeSecrets: true });
    assert.equal(selected.worksheets.length, 1);
    assert.ok(text(selected).includes('"=1+1"'));
    selected.worksheets[0].eachRow(row => row.eachCell(cell => assert.notEqual(cell.type, ExcelJS.ValueType.Formula)));
    const ssh = await book(manager, exportPath, { ids: [fixtures[1].id], includeSecrets: true, acknowledgeSecrets: true });
    assert.ok(text(ssh).includes(privateKey.replaceAll("\n", "\\n")));
    assert.ok(text(ssh).includes("fixture-key-passphrase"));
    await request(manager, exportPath, "POST", { ids: [fixtures[2].id] }, 409);
    const archived = await book(manager, exportPath, { ids: [fixtures[2].id], includeArchived: true });
    assert.ok(text(archived).includes("fixture-archived-content"));
    await request(manager, exportPath, "POST", { ids: [fixtures[0].id, "harbor"] }, 409);
    await db.grant.update({ where: { vaultId_userId: { vaultId: "veritabani", userId: managerUser.id } }, data: { level: "WRITE" } });
    await request(manager, exportPath, "POST", {}, 403);
    const superadminBook = await book(recovery, exportPath, { ids: ["finans-oracle"] });
    assert.equal(superadminBook.worksheets[0].rowCount, 2);
    const personalId = randomUUID();
    await db.personalEntry.create({ data: { id: personalId, ownerId: readerUser.id, title: "Kişisel örnek", kind: "Hesap / Parola", username: "0012", tags: [], ciphertext: encrypt(JSON.stringify({ password: "personal-export-test-only", notes: "kişisel" }), `personal:${readerUser.id}:${personalId}`, key), fields: ["password", "notes"] } });
    const personal = await book(reader, "/personal/export.xlsx");
    assert.equal(personal.worksheets[0].name, "Hesaplar ve parolalar");
    assert.ok(!text(personal).includes("personal-export-test-only"));
    await request(recovery, "/personal/export.xlsx", "POST", { ids: [personalId], includeSecrets: true, acknowledgeSecrets: true }, 409);
    const personalSecret = await book(reader, "/personal/export.xlsx", { ids: [personalId], includeSecrets: true, acknowledgeSecrets: true });
    assert.ok(text(personalSecret).includes("personal-export-test-only"));
    const controlId = randomUUID();
    await db.personalEntry.create({ data: { id: controlId, ownerId: readerUser.id, title: "Kontrol karakteri denemesi", kind: "Hesap / Parola", tags: [], ciphertext: encrypt(JSON.stringify({ password: "test\u0000only" }), `personal:${readerUser.id}:${controlId}`, key), fields: ["password"] } });
    await book(reader, "/personal/export.xlsx", { ids: [controlId] });
    await request(reader, "/personal/export.xlsx", "POST", { ids: [controlId], includeSecrets: true, acknowledgeSecrets: true }, 400);
    const limitVault = "xlsx-limit";
    await db.vault.create({ data: { id: limitVault, name: "Sınır testi", description: "", icon: "lock" } });
    await db.entry.createMany({ data: Array.from({ length: 1001 }, (_, i) => ({ title: `Kayıt ${i}`, vaultId: limitVault, kind: "Güvenli not", environment: "Test", tags: [], ciphertext: "not-decrypted-limit-fixture", fields: [], updatedById: managerUser.id })) });
    await request(recovery, `/vaults/${limitVault}/export.xlsx`, "POST", {}, 413);
    assert.deepEqual(await db.entry.findMany({ where: { vaultId: { not: limitVault } }, orderBy: { id: "asc" } }), before);
    assert.ok(events.some(event => event.event === "vault.excel_export" && event.outcome === "success"));
    assert.ok(events.some(event => event.event === "personal.excel_export" && event.outcome === "success"));
    assert.ok(!JSON.stringify(events).includes("fixture-key-passphrase") && !JSON.stringify(events).includes("personal-export-test-only"));
  } finally {
    if (server) await new Promise<void>(resolve => server!.close(() => resolve()));
    await close();
  }
});
