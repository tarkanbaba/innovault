import { randomUUID } from "node:crypto";
import type { Response, Router } from "express";
import { z } from "zod";
import type { PersonalEntry, PrismaClient, User } from "./generated/client.js";
import { limitPerMinute, principal, recheck } from "./auth.js";
import { decrypt, encrypt } from "./crypto.js";
import { Problem } from "./policy.js";
import { lockPolicy, type Runtime, type Store } from "./runtime.js";
import { archiveSchema, deleteEntrySchema, parse } from "./validation.js";

const text = (max: number) => z.string().trim().max(max);
const secretsSchema = z.strictObject({ password: z.string().max(4096).optional(), url: text(2048).optional(), notes: z.string().max(16000).optional() });
const contentSchema = z.strictObject({
  title: text(100).min(1), kind: z.enum(["Hesap / Parola", "Güvenli not"]), username: text(255).optional(),
  tags: z.array(text(60).min(1)).max(30), secrets: secretsSchema,
});
const draftSchema = contentSchema.extend({ version: z.number().int().min(0), removed: z.array(z.enum(["password", "url", "notes"])).max(3).default([]) });
const selectionSchema = z.strictObject({ ids: z.array(z.uuid()).min(1).max(1000).optional() });
const backupSchema = z.strictObject({
  format: z.literal("innovault.personal"), version: z.literal(1), exportedAt: z.iso.datetime(),
  entries: z.array(contentSchema.extend({ archived: z.boolean() })).min(1).max(1000),
});
const listSelect = { id: true, title: true, kind: true, tags: true, version: true, archived: true, updatedAt: true } as const;
const detailSelect = { ...listSelect, username: true, fields: true, ciphertext: true } as const;
const context = (ownerId: string, id: string) => `personal:${ownerId}:${id}`;
type Secrets = z.infer<typeof secretsSchema>;

function validate(input: z.infer<typeof contentSchema>, previous: Secrets = {}, removed: string[] = []) {
  const secrets: Secrets = { ...previous, ...Object.fromEntries(Object.entries(input.secrets).filter(([, value]) => value !== "")) };
  for (const field of removed) delete secrets[field as keyof Secrets];
  if (input.kind === "Güvenli not") {
    if (!secrets.notes?.trim()) throw new Problem(400, "Güvenli not içeriği gerekli.", { notes: "Not içeriğini gir." });
    return { username: null, secrets: { notes: secrets.notes } };
  }
  if (!secrets.password) throw new Problem(400, "Hesap kaydı için şifre gerekli.", { password: "Şifreyi gir." });
  if (secrets.url) {
    try {
      const url = new URL(/^https?:\/\//i.test(secrets.url) ? secrets.url : `https://${secrets.url}`);
      if (!url.hostname || !["http:", "https:"].includes(url.protocol) || url.username || url.password || /\s/.test(secrets.url)) throw new Error();
      secrets.url = url.href;
    } catch { throw new Problem(400, "Geçerli bir http:// veya https:// web adresi gir.", { url: "Web adresini kontrol et." }); }
  }
  return { username: input.username || null, secrets };
}

export function personalRoutes(router: Router, db: PrismaClient, runtime: Runtime) {
  const transferLimit = limitPerMinute(10);
  const owned = <T>(res: Response, run: (tx: Store, owner: User) => Promise<T>) => db.$transaction(async tx => {
    const policy = await lockPolicy(tx);
    const owner = await recheck(tx, principal(res), policy);
    return run(tx, owner);
  }, { timeout: 15000 });
  const read = (entry: Pick<PersonalEntry, "id" | "ciphertext">, ownerId: string) => secretsSchema.parse(JSON.parse(decrypt(entry.ciphertext, context(ownerId, entry.id), runtime.key)));
  const metadata = (entry: Omit<PersonalEntry, "ownerId" | "ciphertext" | "fields" | "username"> & { username?: string | null; fields?: string[] }, owner: User) => ({
    ...entry, vault: "personal", environment: "Kişisel", updatedBy: owner.displayName,
  });

  router.get("/personal/entries", async (_req, res) => {
    res.json(await owned(res, async (tx, owner) => (await tx.personalEntry.findMany({ where: { ownerId: owner.id }, select: listSelect, orderBy: { updatedAt: "desc" } })).map(entry => metadata(entry, owner))));
  });
  router.post("/personal/entries", async (req, res) => {
    const input = parse(draftSchema, req.body);
    if (input.version !== 0) throw new Problem(400, "Yeni kayıt sürümü geçersiz.");
    const saved = await owned(res, async (tx, owner) => {
      const { username, secrets } = validate(input, {}, input.removed);
      const id = randomUUID();
      const entry = await tx.personalEntry.create({ data: {
        id, ownerId: owner.id, title: input.title, kind: input.kind, username, tags: input.tags,
        fields: Object.keys(secrets), ciphertext: encrypt(JSON.stringify(secrets), context(owner.id, id), runtime.key),
      }, select: { ...listSelect, username: true, fields: true } });
      return metadata(entry, owner);
    });
    res.locals.securityTargetId = saved.id;
    res.status(201).json(saved);
  });
  router.get("/personal/entries/:id", async (req, res) => {
    res.json(await owned(res, async (tx, owner) => {
      const entry = await tx.personalEntry.findFirst({ where: { id: String(req.params.id), ownerId: owner.id }, select: detailSelect });
      if (!entry) throw new Problem(404, "Kişisel kayıt bulunamadı.");
      const { ciphertext: _, ...publicData } = entry;
      const { password: _password, ...values } = read(entry, owner.id);
      return { ...metadata(publicData, owner), values };
    }));
  });
  router.patch("/personal/entries/:id", async (req, res) => {
    const input = parse(draftSchema, req.body);
    res.json(await owned(res, async (tx, owner) => {
      const entry = await tx.personalEntry.findFirst({ where: { id: String(req.params.id), ownerId: owner.id } });
      if (!entry) throw new Problem(404, "Kişisel kayıt bulunamadı.");
      if (entry.version !== input.version || entry.archived) throw new Problem(409, "Kayıt değişti veya arşivlendi. Yeniden aç.");
      const { username, secrets } = validate(input, read(entry, owner.id), input.removed);
      const saved = await tx.personalEntry.update({ where: { id: entry.id }, data: {
        title: input.title, kind: input.kind, username, tags: input.tags, fields: Object.keys(secrets), version: { increment: 1 },
        ciphertext: encrypt(JSON.stringify(secrets), context(owner.id, entry.id), runtime.key),
      }, select: { ...listSelect, username: true, fields: true } });
      return metadata(saved, owner);
    }));
  });
  router.patch("/personal/entries/:id/archive", async (req, res) => {
    const { version, archived } = parse(archiveSchema, req.body);
    await owned(res, async (tx, owner) => {
      const entry = await tx.personalEntry.findFirst({ where: { id: String(req.params.id), ownerId: owner.id } });
      if (!entry) throw new Problem(404, "Kişisel kayıt bulunamadı.");
      if (entry.version !== version) throw new Problem(409, "Kayıt değişti. Yeniden aç.");
      await tx.personalEntry.update({ where: { id: entry.id }, data: { archived, version: { increment: 1 } } });
    });
    res.sendStatus(204);
  });
  router.delete("/personal/entries/:id", async (req, res) => {
    const { version } = parse(deleteEntrySchema, req.body);
    await owned(res, async (tx, owner) => {
      const entry = await tx.personalEntry.findFirst({ where: { id: String(req.params.id), ownerId: owner.id } });
      if (!entry) throw new Problem(404, "Kişisel kayıt bulunamadı.");
      if (entry.version !== version) throw new Problem(409, "Kayıt değişti. Yeniden aç.");
      await tx.personalEntry.delete({ where: { id: entry.id } });
    });
    res.sendStatus(204);
  });
  router.post("/personal/entries/:id/secrets/:field/:action", async (req, res) => {
    if (!["reveal", "copy"].includes(String(req.params.action))) throw new Problem(404, "İşlem bulunamadı.");
    const value = await owned(res, async (tx, owner) => {
      const entry = await tx.personalEntry.findFirst({ where: { id: String(req.params.id), ownerId: owner.id } });
      if (!entry) throw new Problem(404, "Kişisel kayıt bulunamadı.");
      const field = String(req.params.field);
      if (!entry.fields.includes(field)) throw new Problem(404, "Alan bulunamadı.");
      return read(entry, owner.id)[field as keyof Secrets];
    });
    res.json({ value });
  });
  router.post("/personal/export", async (req, res) => {
    transferLimit(principal(res).user.id);
    const { ids } = parse(selectionSchema, req.body);
    const backup = await owned(res, async (tx, owner) => {
      const entries = await tx.personalEntry.findMany({ where: { ownerId: owner.id, ...(ids && { id: { in: ids } }) }, orderBy: { updatedAt: "desc" }, take: 1001 });
      if (ids && entries.length !== new Set(ids).size) throw new Problem(404, "Seçilen kişisel kayıtlardan biri bulunamadı.");
      if (!entries.length) throw new Problem(400, "Dışa aktarılacak kişisel kayıt yok.");
      if (entries.length > 1000) throw new Problem(400, "Tek dosyada en fazla 1000 kayıt dışa aktarılabilir. Kayıt seçerek devam et.");
      return { format: "innovault.personal", version: 1, exportedAt: new Date().toISOString(), entries: entries.map(entry => ({
        title: entry.title, kind: entry.kind, username: entry.username || undefined, tags: entry.tags, archived: entry.archived, secrets: read(entry, owner.id),
      })) };
    });
    if (Buffer.byteLength(JSON.stringify(backup), "utf8") > 6 * 1024 * 1024) throw new Problem(413, "Yedek çok büyük. Daha az kayıt seçerek dışa aktar.");
    res.json(backup);
  });
  router.post("/personal/import", async (req, res) => {
    transferLimit(principal(res).user.id);
    const backup = parse(backupSchema, req.body);
    const prepared = backup.entries.map(item => ({ ...item, ...validate(item) }));
    await owned(res, async (tx, owner) => {
      await tx.personalEntry.createMany({ data: prepared.map(item => {
        const id = randomUUID();
        return { id, ownerId: owner.id, title: item.title, kind: item.kind, username: item.username, tags: item.tags, archived: item.archived,
          fields: Object.keys(item.secrets), ciphertext: encrypt(JSON.stringify(item.secrets), context(owner.id, id), runtime.key), updatedAt: new Date() };
      }) });
    });
    res.status(201).json({ count: prepared.length });
  });
}
