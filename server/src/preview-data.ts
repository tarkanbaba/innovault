import { readFile, readdir } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { encrypt, hashPassword } from "./crypto.js";
import type { Directory, Candidate, RuntimeDirectory } from "./directory.js";
import type { PrismaClient, Prisma } from "./generated/client.js";
import { normalizeUsername, Problem } from "./policy.js";
import { bootstrap, connect } from "./runtime.js";
import { defaultSettings } from "./validation.js";

export const previewRecovery = { recoveryUsername: "kurtarma", recoveryPassword: "Ornek-Kurtarma-2026!" };
export const previewLocalPassword = "Ornek-Yerel-2026!";
export const previewDirectoryPassword = "Ornek-Dizin-2026!";
export const previewBindPassword = "Ornek-Bind-2026!";
export const previewEndpoints = new Set(["dizin.kurum.example:636", "yedek.kurum.example:636", "erisilemez.kurum.example:636"]);
export const previewSettings = {
  ...defaultSettings, host: "dizin.kurum.example", secondaryHost: "yedek.kurum.example", baseDN: "DC=kurum,DC=example",
  searchBase: "OU=Kullanicilar,DC=kurum,DC=example", bindDN: "CN=Kasa Arama,DC=kurum,DC=example",
};

const candidates: Candidate[] = [
  { id: "ad:00000000000000000000000000000001", username: "selin.aras", displayName: "Selin Aras", firstName: "Selin", lastName: "Aras", department: "Platform", disabled: false },
  { id: "ad:00000000000000000000000000000002", username: "emre.demir", displayName: "Emre Demir", firstName: "Emre", lastName: "Demir", department: "Finans", disabled: false },
  { id: "ad:00000000000000000000000000000003", username: "deniz.kaya", displayName: "Deniz Kaya", firstName: "Deniz", lastName: "Kaya", department: "Finans", disabled: false },
  { id: "ad:00000000000000000000000000000004", username: "kurtarma", displayName: "Dizin Operatörü", firstName: "Dizin", lastName: "Operatörü", department: "BT", disabled: false },
  { id: "ad:00000000000000000000000000000005", username: "beril.sen", displayName: "Beril Şen", firstName: "Beril", lastName: "Şen", department: "Platform", disabled: true },
];

function available(config: RuntimeDirectory): "primary" | "secondary" {
  if (config.bindPassword !== previewBindPassword || config.baseDN.toLowerCase() !== previewSettings.baseDN.toLowerCase() ||
    config.bindDN.toLowerCase() !== previewSettings.bindDN.toLowerCase() || (config.searchBase && config.searchBase.toLowerCase() !== previewSettings.searchBase.toLowerCase()) ||
    config.userAttribute.toLowerCase() !== "samaccountname" || config.objectClass.toLowerCase() !== "user") {
    throw new Problem(503, "Örnek dizin bağlantısı veya eşleştirmesi doğrulanamadı.");
  }
  if (["dizin.kurum.example", "yedek.kurum.example"].includes(config.host)) return "primary";
  if (config.secondaryHost === "yedek.kurum.example") return "secondary";
  throw new Problem(503, "Örnek dizin uç noktalarına erişilemedi.");
}
export const previewDirectory: Directory = {
  test: async config => available(config),
  search: async (config, query) => {
    available(config);
    const term = normalizeUsername(query);
    return candidates.filter(user => normalizeUsername([user.username, user.displayName].join(" ")).includes(term));
  },
  find: async (config, name) => { available(config); return candidates.find(user => user.username === name); },
  authenticate: async (config, name, id, password) => {
    available(config);
    return password === previewDirectoryPassword && candidates.some(user => user.id === id && user.username === name && !user.disabled);
  },
};

export async function previewDatabase(path?: string) {
  const local = await PGlite.create(path);
  try {
    await local.exec('CREATE TABLE IF NOT EXISTS "_preview_migrations" (name TEXT PRIMARY KEY)');
    const migrations = new URL("../prisma/migrations/", import.meta.url);
    const applied = await local.query<{ name: string }>('SELECT name FROM "_preview_migrations"');
    const known = new Set(applied.rows.map(row => row.name));
    for (const dir of (await readdir(migrations, { withFileTypes: true })).filter(item => item.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
      if (known.has(dir.name)) continue;
      await local.transaction(async tx => {
        await tx.exec(await readFile(new URL(`${dir.name}/migration.sql`, migrations), "utf8"));
        await tx.query('INSERT INTO "_preview_migrations" (name) VALUES ($1)', [dir.name]);
      });
    }
    const socket = new PGLiteSocketServer({ db: local, port: 0, host: "127.0.0.1", maxConnections: 1 });
    await socket.start();
    const db = connect(`postgresql://postgres@${socket.getServerConn()}/postgres`, 1);
    return { db, close: async () => { await db.$disconnect(); await socket.stop(); await local.close(); } };
  } catch (error) {
    await local.close();
    throw error;
  }
}

type Sample = { id: string; vaultId: string; title: string; kind: string; environment: string; username?: string; tags: string[]; secrets: Record<string, string> };
const database = { password: "Ornek-Kasa-2026!", host: "oracle-prod.kurum.example", port: "1521", service: "FINPROD" };
const sampleEntries: Sample[] = [
  { id: "finans-oracle", vaultId: "veritabani", title: "Finans Oracle", kind: "Veritabanı", environment: "Üretim", username: "svc_finans_ops", tags: ["oracle", "finans"], secrets: { ...database, tns: "(DESCRIPTION=\n  (ADDRESS=(PROTOCOL=TCP)(HOST=oracle-prod.kurum.example)(PORT=1521))\n  (CONNECT_DATA=(SERVICE_NAME=FINPROD))\n)", notes: "Finans uygulamasının örnek bağlantısı." } },
  { id: "raporlama", vaultId: "veritabani", title: "Raporlama PostgreSQL", kind: "Veritabanı", environment: "Üretim", username: "report_viewer", tags: ["postgresql", "rapor"], secrets: { ...database, host: "reports.kurum.example", port: "5432", service: "reports" } },
  { id: "erp-test", vaultId: "veritabani", title: "ERP Test Oracle", kind: "Veritabanı", environment: "Test", username: "svc_erp_test", tags: ["oracle", "erp"], secrets: { ...database, service: "ERPTEST" } },
  { id: "yedekleme", vaultId: "veritabani", title: "Yedekleme erişim notu", kind: "Güvenli not", environment: "Üretim", tags: ["yedekleme"], secrets: { notes: "Geri yükleme talepleri veri operasyon ekibi üzerinden açılır." } },
  { id: "harbor", vaultId: "uygulamalar", title: "Harbor Robot Hesabı", kind: "Uygulama hesabı", environment: "Üretim", username: "robot-build", tags: ["harbor", "ci"], secrets: { token: "demo-token-123", url: "https://harbor.kurum.example" } },
  { id: "vpn", vaultId: "altyapi", title: "VPN Operasyon Notu", kind: "Güvenli not", environment: "Üretim", tags: ["vpn"], secrets: { notes: "İkinci doğrulama cihazı BT desteğinden alınır." } },
];

export async function seedPreview(db: PrismaClient, key: Buffer) {
  const recovery = await bootstrap(db, previewRecovery);
  if (await db.user.count({ where: { recovery: null } })) return;
  const passwordHash = await hashPassword(previewLocalPassword);
  await db.$transaction(async tx => {
    const vaults = [
      { id: "veritabani", name: "Veritabanları", icon: "database", description: "Veritabanı bağlantıları ve servis hesapları." },
      { id: "uygulamalar", name: "Uygulama Hesapları", icon: "grid", description: "Kurum içi uygulama ve servis hesapları." },
      { id: "altyapi", name: "Altyapı", icon: "server", description: "Sunucu erişimleri ve operasyon notları." },
    ];
    for (const vault of vaults) await tx.vault.create({ data: {
      ...vault, grants: { create: { userId: recovery.id, level: "MANAGE" } },
    } });
    const common = { passwordHash, source: "LOCAL" as const };
    const people: Prisma.UserCreateInput[] = [
      { ...common, username: "ece.yilmaz", firstName: "Ece", lastName: "Yılmaz", displayName: "Ece Yılmaz",
        grants: { create: [{ vaultId: "veritabani", level: "MANAGE" }, { vaultId: "uygulamalar", level: "WRITE" }] } },
      { ...common, username: "deniz.kaya", firstName: "Deniz", lastName: "Kaya", displayName: "Deniz Kaya",
        grants: { create: { vaultId: "veritabani", level: "READ" } } },
      { ...common, username: "mert.aydin", firstName: "Mert", lastName: "Aydın", displayName: "Mert Aydın", role: "ADMIN" },
    ];
    const [editor] = await Promise.all(people.map(data => tx.user.create({ data })));
    await tx.directoryConfig.update({ where: { id: 1 }, data: { settings: previewSettings } });
    const now = Date.now();
    for (const [index, entry] of sampleEntries.entries()) {
      const { secrets, ...metadata } = entry;
      await tx.entry.create({ data: {
        ...metadata, fields: Object.keys(secrets), ciphertext: encrypt(JSON.stringify(secrets), `entry:${entry.vaultId}:${entry.id}`, key),
        updatedAt: new Date(now - index * 60_000), updatedById: editor.id,
      } });
    }
  }, { timeout: 15000 });
}
