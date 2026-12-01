import ExcelJS from "exceljs";
import type { Response, Router } from "express";
import { z } from "zod";
import { principal, recheck, limitPerMinute } from "./auth.js";
import { decrypt } from "./crypto.js";
import type { PrismaClient } from "./generated/client.js";
import { isSuperadmin, Problem, requireLevel } from "./policy.js";
import { lockPolicy, type Runtime } from "./runtime.js";
import { entrySecrets, fieldsByKind, parse } from "./validation.js";

const maximum = 1000;
const maxPlainBytes = 6 * 1024 * 1024;
const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const hidden = new Set(["password", "token", "privateKey", "passphrase"]);
const selectionSchema = z.strictObject({
  ids: z.array(z.string().min(1).max(100)).min(1).max(maximum).refine(ids => new Set(ids).size === ids.length, "Aynı kayıt birden fazla seçilemez.").optional(),
  includeArchived: z.boolean().default(false),
  includeSecrets: z.boolean().default(false),
  acknowledgeSecrets: z.boolean().default(false),
}).refine(value => !value.includeSecrets || value.acknowledgeSecrets, { message: "Gizli alanların şifresiz Excel dosyasına eklenmesini onayla.", path: ["acknowledgeSecrets"] });

const labels: Record<string, string> = {
  title: "Başlık", environment: "Ortam", username: "Kullanıcı adı", password: "Şifre", token: "Token",
  host: "Sunucu adresi", port: "Port", service: "Veritabanı / servis adı", tns: "TNS bilgisi", notes: "Notlar",
  url: "Bağlantı URL’si", protocol: "Protokol", path: "URL yolu", privateKey: "Özel anahtar", publicKey: "Açık anahtar",
  passphrase: "Anahtar parolası", fingerprint: "Parmak izi",
};
const sheets: Record<string, string> = { "Veritabanı": "Veritabanları", "Web erişimi": "Web erişimleri", "Sunucu hesabı": "Sunucu hesapları", "SSH anahtarı": "SSH anahtarları", "Güvenli not": "Güvenli notlar", "Uygulama hesabı": "Uygulama hesapları", "Hesap / Parola": "Hesaplar ve parolalar" };
const personalFields = { "Hesap / Parola": ["password", "url", "notes"], "Güvenli not": ["notes"] };
type ExportEntry = { title: string; kind: string; environment: string; username: string | null; values: Record<string, string | undefined> };

async function workbook(entries: ExportEntry[], name: string, includeSecrets: boolean, personal: boolean) {
  const book = new ExcelJS.Workbook();
  book.creator = "InnoVault";
  book.title = name;
  book.subject = includeSecrets ? "Gizli alanlar dahil — şifresiz dışa aktarım" : "Gizli alanlar hariç dışa aktarım";
  book.created = new Date();
  for (const kind of Object.keys(sheets)) {
    const group = entries.filter(entry => entry.kind === kind);
    if (!group.length) continue;
    const fields: readonly string[] = personal ? personalFields[kind as keyof typeof personalFields] ?? [] : fieldsByKind[kind as keyof typeof fieldsByKind] ?? [];
    const credentialFields = fields.filter(field => hidden.has(field));
    const connectionFields = fields.filter(field => !hidden.has(field) && field !== "notes");
    const columns = ["title", ...(!personal ? ["environment"] : []), ...(kind !== "Güvenli not" ? ["username"] : []),
      ...(includeSecrets ? credentialFields : []), ...connectionFields, "notes"];
    const sheet = book.addWorksheet(sheets[kind], { views: [{ state: "frozen", ySplit: 1 }], properties: { defaultRowHeight: 24 } });
    sheet.columns = columns.map(key => ({ key, header: labels[key], width: ["tns", "notes", "privateKey", "publicKey"].includes(key) ? 64 : key === "port" ? 12 : key === "environment" ? 15 : 30 }));
    const header = sheet.getRow(1);
    header.height = 30;
    header.eachCell(cell => {
      cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF243B5A" } };
      cell.alignment = { vertical: "middle", wrapText: true };
    });
    for (const [index, entry] of group.entries()) {
      const values: Record<string, string> = { title: entry.title, environment: entry.environment, username: entry.username ?? "" };
      // Assign string cell values explicitly: formula-like text, leading zeroes and keys remain literal text.
      for (const field of fields) if (includeSecrets || !hidden.has(field)) values[field] = entry.values[field] ?? "";
      for (const column of columns) {
        const value = values[column] ?? "";
        // ExcelJS drops XML control characters. Fail rather than silently alter credentials or notes.
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|_x[0-9a-f]{4}_/i.test(value) || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(value)) {
          throw new Problem(400, "Seçilen kayıtlarda Excel’de kayıpsız temsil edilemeyen karakterler var. Farklı kayıt seç veya kişisel kayıtlar için şifreli yedek biçimini kullan.");
        }
      }
      const row = sheet.addRow(columns.map(key => String(values[key] ?? "")));
      row.height = columns.some(key => (values[key] ?? "").includes("\n")) ? 72 : 28;
      row.eachCell({ includeEmpty: true }, cell => {
        cell.numFmt = "@";
        cell.font = { name: "Calibri", size: 11, color: { argb: "FF243248" } };
        cell.alignment = { vertical: "top", wrapText: true };
        if (index % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF3F6FB" } };
      });
    }
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: group.length + 1, column: columns.length } };
  }
  return Buffer.from(await book.xlsx.writeBuffer());
}

async function send(res: Response, entries: ExportEntry[], name: string, includeSecrets: boolean, personal: boolean) {
  if (!entries.length) throw new Problem(400, "Dışa aktarılacak kayıt bulunamadı.");
  if (Buffer.byteLength(JSON.stringify(entries), "utf8") > maxPlainBytes) throw new Problem(413, "Aktarım çok büyük. Daha az kayıt seçerek tekrar dene.");
  const bytes = await workbook(entries, name, includeSecrets, personal);
  const filename = `innovault-${personal ? "kisisel" : "kasa"}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  res.set("Content-Type", mime);
  res.set("Content-Disposition", `attachment; filename="${filename}"`);
  res.send(bytes);
}

export function excelRoutes(router: Router, db: PrismaClient, runtime: Runtime) {
  const rateLimit = limitPerMinute(10);
  router.post("/vaults/:vaultId/export.xlsx", async (req, res) => {
    const actor = principal(res);
    rateLimit(actor.user.id);
    const input = parse(selectionSchema, req.body);
    const vaultId = String(req.params.vaultId);
    const snapshot = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config);
      const vault = await tx.vault.findUnique({ where: { id: vaultId } });
      if (!vault) throw new Problem(404, "Kasa bulunamadı.");
      if (!isSuperadmin(user)) requireLevel((await tx.grant.findUnique({ where: { vaultId_userId: { vaultId, userId: user.id } } }))?.level, "MANAGE");
      const records = await tx.entry.findMany({ where: { vaultId, ...(input.ids && { id: { in: input.ids } }), ...(!input.includeArchived && { archived: false }) }, take: maximum + 1, orderBy: [{ title: "asc" }, { id: "asc" }] });
      if (records.length > maximum) throw new Problem(413, "Tek seferde en fazla 1000 kayıt aktarılabilir. Daha az kayıt seç.");
      if (input.ids && records.length !== input.ids.length) throw new Problem(409, "Seçilen kayıtlar değişti, arşivlendi veya bu kasaya ait değil. Listeyi yenileyip tekrar seç.");
      return { name: vault.name, entries: records.map(entry => {
        const values = entrySecrets.parse(JSON.parse(decrypt(entry.ciphertext, `entry:${vaultId}:${entry.id}`, runtime.key)));
        return { title: entry.title, kind: entry.kind, environment: entry.environment, username: entry.username,
          values: Object.fromEntries(Object.entries(values).filter(([field]) => entry.fields.includes(field) && (input.includeSecrets || !hidden.has(field)))) };
      }) };
    }, { timeout: 15000 });
    await send(res, snapshot.entries, snapshot.name, input.includeSecrets, false);
  });
  router.post("/personal/export.xlsx", async (req, res) => {
    const actor = principal(res);
    rateLimit(actor.user.id);
    const input = parse(selectionSchema, req.body);
    const entries = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const owner = await recheck(tx, actor, config);
      const records = await tx.personalEntry.findMany({ where: { ownerId: owner.id, ...(input.ids && { id: { in: input.ids } }), ...(!input.includeArchived && { archived: false }) }, take: maximum + 1, orderBy: [{ title: "asc" }, { id: "asc" }] });
      if (records.length > maximum) throw new Problem(413, "Tek seferde en fazla 1000 kayıt aktarılabilir. Daha az kayıt seç.");
      if (input.ids && records.length !== input.ids.length) throw new Problem(409, "Seçilen kayıtlar değişti veya kişisel kasana ait değil. Listeyi yenileyip tekrar seç.");
      return records.map(entry => {
        const values = entrySecrets.parse(JSON.parse(decrypt(entry.ciphertext, `personal:${owner.id}:${entry.id}`, runtime.key)));
        return { title: entry.title, kind: entry.kind, environment: "Kişisel", username: entry.username,
          values: Object.fromEntries(Object.entries(values).filter(([field]) => entry.fields.includes(field) && (input.includeSecrets || !hidden.has(field)))) };
      });
    }, { timeout: 15000 });
    await send(res, entries, "Kişisel kasam", input.includeSecrets, true);
  });
}
