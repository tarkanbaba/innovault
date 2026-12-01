import express, { type ErrorRequestHandler } from "express";
import type { PrismaClient } from "./generated/client.js";
import { adminRoutes } from "./admin.js";
import { auth } from "./auth.js";
import { ldap, type Directory } from "./directory.js";
import { Problem } from "./policy.js";
import type { Runtime } from "./runtime.js";
import { vaultRoutes } from "./vaults.js";
import { personalRoutes } from "./personal.js";
import { favoriteRoutes } from "./favorites.js";
import { excelRoutes } from "./excel-export.js";
import { securityEvents } from "./security-log.js";

export function createApp(db: PrismaClient, runtime: Runtime, directory: Directory = ldap) {
  const app = express();
  app.disable("x-powered-by");
  if (runtime.trustedProxies?.length) app.set("trust proxy", runtime.trustedProxies);
  app.use((_req, res, next) => {
    res.set("X-Content-Type-Options", "nosniff");
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "same-origin");
    res.set("X-Frame-Options", "DENY");
    next();
  });
  const router = express.Router();
  router.use(securityEvents(runtime.securityLog));
  router.get("/health/live", (_req, res) => res.json({ status: "ok" }));
  router.get("/health/ready", async (_req, res) => {
    await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 }, select: { id: true } });
    res.json({ status: "ok" });
  });
  const normalJson = express.json({ limit: "48kb" });
  const importJson = express.json({ limit: "10mb" });
  router.use((req, res, next) => (req.method === "POST" && req.path === "/personal/import" ? importJson : normalJson)(req, res, next));
  auth(router, db, runtime, directory);
  if (runtime.ldapTestOnly) {
    router.use((req, _res, next) => {
      const read = req.method === "GET" && ["/admin/ldap", "/vaults", "/entries"].includes(req.path);
      const test = req.method === "POST" && req.path === "/admin/ldap/test";
      if (!read && !test) throw new Problem(403, "Bu yerel oturum yalnızca LDAP bağlantısını test eder.");
      next();
    });
  }
  adminRoutes(router, db, runtime, directory);
  vaultRoutes(router, db, runtime);
  personalRoutes(router, db, runtime);
  favoriteRoutes(router, db);
  excelRoutes(router, db, runtime);
  router.use((_req, _res) => { throw new Problem(404, "API yolu bulunamadı."); });
  app.use(`${runtime.basePath}/api/v1`, router);
  const onError: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof Problem) return res.status(error.status).json({ message: error.message, ...(error.fields && { fields: error.fields }) });
    if (error?.type === "entity.parse.failed") return res.status(400).json({ message: "İstek JSON biçiminde olmalı." });
    if (error?.type === "entity.too.large") return res.status(413).json({ message: "İstek sınırı aşıldı." });
    if (error?.code === "P2002") return res.status(409).json({ message: "Kullanıcı adı veya kimlik zaten kullanılıyor." });
    if (error?.code === "P2034") return res.status(409).json({ message: "Veri eşzamanlı değişti. Yeniden dene." });
    console.error("API isteği tamamlanamadı.", typeof error?.code === "string" ? error.code : error?.name ?? "Error");
    return res.status(500).json({ message: "Sunucu işlemi tamamlayamadı." });
  };
  app.use(onError);
  return app;
}
