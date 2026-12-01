import { randomUUID } from "node:crypto";
import type { Router } from "express";
import type { Directory, Candidate } from "./directory.js";
import { directoryTransport } from "./directory.js";
import type { DirectoryConfig, PrismaClient, User } from "./generated/client.js";
import { bindContext, limitPerMinute, principal, recheck, requireAdmin, runtimeDirectory } from "./auth.js";
import { checkPassword, encrypt, hashPassword } from "./crypto.js";
import { accountStatus, canAccess, isSuperadmin, modeSource, Problem, requireLevel } from "./policy.js";
import { lockPolicy, type Runtime, type Store } from "./runtime.js";
import { configSchema, createVaultSchema, directoryUserSchema, grantsSchema, localUserSchema, parse, querySchema, recoverySchema, resetSchema, settingsSchema, userUpdateSchema } from "./validation.js";
import type { z } from "zod";
import { z as schema } from "zod";

type Grants = z.infer<typeof grantsSchema>;
type Collision = "active" | "inactive" | "dormant" | "protected";
const conflictMessage: Record<Collision, string> = {
  active: "Bu kullanıcı adı veya dizin kimliği zaten kayıtlı.",
  inactive: "Bu kullanıcı adı mevcut bir pasif hesaba ait.",
  dormant: "Bu kullanıcı adı mevcut bir uyuyan hesaba ait.",
  protected: "Bu kullanıcı adı korumalı kurtarma hesabına ait.",
};
const collision = (user: User, enabled: boolean): Collision => user.recovery ? "protected" : accountStatus(user, enabled);

function adminConfig(row: DirectoryConfig, recoveryUsername?: string) {
  return {
    ...settingsSchema.parse(row.settings), enabled: row.enabled, version: row.version,
    bindPasswordPresent: Boolean(row.bindCiphertext), recoveryUsername: recoveryUsername ?? "",
  };
}

export async function assignableVaults(db: Store, actorId: string) {
  const actor = await db.user.findUniqueOrThrow({ where: { id: actorId } });
  return db.vault.findMany({ where: isSuperadmin(actor) ? {} : { grants: { some: { userId: actorId, level: "MANAGE" } } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
}

async function ensureAssignable(db: Store, actorId: string, grants: Grants) {
  const assignable = await assignableVaults(db, actorId);
  const ids = new Set(assignable.map(vault => vault.id));
  if (grants.some(grant => !ids.has(grant.vaultId))) throw new Problem(403, "Yalnızca yönettiğin kasalara yetki atayabilirsin.");
  return [...ids];
}

export async function protectVaultManagers(db: Store, targetId: string, removingFrom: string[]) {
  if (await db.user.findFirst({ where: { recovery: true, active: true, role: "ADMIN", source: "LOCAL" }, select: { id: true } })) return;
  if (!removingFrom.length) return;
  const abandoned = await db.vault.findFirst({
    where: {
      id: { in: removingFrom },
      grants: {
        some: { userId: targetId, level: "MANAGE", user: { active: true } },
        none: { userId: { not: targetId }, level: "MANAGE", user: { active: true } },
      },
    },
    select: { name: true },
  });
  if (abandoned) throw new Problem(409, `${abandoned.name} kasasında en az bir etkin kasa yöneticisi kalmalı.`);
}

async function existingIdentity(db: Store, username: string, id?: string) {
  const matches = await db.user.findMany({ where: { OR: [{ username }, ...(id ? [{ directoryId: id }] : [])] } });
  return matches.find(user => user.recovery) ?? matches[0];
}

function candidateSummary(candidate: Candidate, users: User[], enabled: boolean) {
  const matches = users.filter(user => user.username === candidate.username || user.directoryId === candidate.id);
  const existing = matches.find(user => user.recovery) ?? matches[0];
  return {
    id: candidate.id, username: candidate.username, name: candidate.displayName, department: candidate.department,
    disabled: candidate.disabled, conflict: existing ? collision(existing, enabled) : null,
  };
}

export function adminRoutes(router: Router, db: PrismaClient, runtime: Runtime, directory: Directory) {
  const testLimit = limitPerMinute(8);
  const searchLimit = limitPerMinute(40);
  router.use("/admin", (_req, res, next) => { requireAdmin(principal(res)); next(); });

  router.get("/admin/vault-managers", async (_req, res) => {
    const actor = principal(res);
    const { enabled } = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 }, select: { enabled: true } });
    res.json(await db.user.findMany({
      where: { active: true, source: modeSource(enabled), recovery: null, id: { not: actor.user.id } },
      select: { id: true, displayName: true, username: true },
      orderBy: { displayName: "asc" },
    }));
  });

  router.post("/admin/vaults", async (req, res) => {
    const actor = principal(res);
    const { name, description, managerId } = parse(createVaultSchema, req.body);
    const vault = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      await recheck(tx, actor, config, true);
      if (managerId === actor.user.id && !isSuperadmin(actor.user)) throw new Problem(403, "İlk kasa yöneticisi olarak kendi hesabını seçemezsin.");
      const manager = managerId ? await tx.user.findUnique({ where: { id: managerId } }) : undefined;
      if ((managerId && !manager) || (!manager && !isSuperadmin(actor.user)) || (manager && (!canAccess(manager, config.enabled) || (manager.recovery && !isSuperadmin(actor.user))))) {
        throw new Problem(409, "İlk kasa yöneticisi olarak geçerli kimlik modunda aktif bir kullanıcı seç.");
      }
      if (await tx.vault.findFirst({ where: { name: { equals: name, mode: "insensitive" } }, select: { id: true } })) {
        throw new Problem(409, "Bu adda bir kasa zaten var.");
      }
      const created = await tx.vault.create({
        data: {
          id: randomUUID(), name, description, icon: "lock",
          ...(manager && { grants: { create: { userId: manager.id, level: "MANAGE" } } }),
        },
        select: { id: true, name: true },
      });
      if (manager) await tx.user.update({ where: { id: manager.id }, data: { version: { increment: 1 } } });
      return created;
    });
    res.locals.securityTargetId = vault.id;
    res.status(201).json(vault);
  });

  router.get("/admin/ldap", async (_req, res) => {
    const [row, recovery] = await Promise.all([
      db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } }),
      db.user.findUnique({ where: { recovery: true }, select: { username: true } }),
    ]);
    res.json(adminConfig(row, recovery?.username));
  });
  router.post("/admin/ldap/test", async (req, res) => {
    const actor = principal(res);
    testLimit(actor.user.id);
    const { enabled: _enabled, version, bindPassword, ...values } = parse(configSchema, req.body);
    const row = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    if (row.version !== version) throw new Problem(409, "LDAP ayarları başka bir oturumda değişti. Sayfayı yenile.");
    const config = runtimeDirectory(row, runtime, values, bindPassword);
    const endpoint = await directory.test(config);
    res.json({ endpoint, transport: directoryTransport(config, endpoint), preview: Boolean(runtime.preview) });
  });
  router.put("/admin/ldap", async (req, res) => {
    const actor = principal(res);
    const { enabled, version, bindPassword, ...values } = parse(configSchema, req.body);
    const result = await db.$transaction(async tx => {
      const previous = await lockPolicy(tx);
      await recheck(tx, actor, previous, true);
      if (previous.version !== version) throw new Problem(409, "LDAP ayarları başka bir oturumda değişti. Sayfayı yenile.");
      if (enabled) runtimeDirectory(previous, runtime, values, bindPassword);
      const recovery = await tx.user.findUnique({ where: { recovery: true } });
      if (!recovery || !recovery.active || recovery.role !== "ADMIN" || !recovery.passwordHash || recovery.source !== "LOCAL") {
        throw new Problem(409, "Yerel kurtarma yöneticisi doğrulanmadan kimlik modu değiştirilemez.");
      }
      const row = await tx.directoryConfig.update({
        where: { id: 1 },
        data: {
          enabled, settings: values, version: { increment: 1 },
          ...(bindPassword && { bindCiphertext: encrypt(bindPassword, bindContext, runtime.key) }),
        },
      });
      if (previous.enabled !== enabled) {
        await tx.session.deleteMany({ where: { user: enabled ? { source: "LOCAL", recovery: null } : { source: "LDAP" } } });
      }
      return { ...adminConfig(row, recovery.username), signedOut: actor.user.source !== modeSource(enabled) && !actor.user.recovery };
    });
    res.json(result);
  });
  router.put("/admin/ldap/recovery", async (req, res) => {
    const actor = principal(res);
    if (!actor.user.recovery || !actor.user.passwordHash) throw new Problem(403, "Bu ayarı yalnızca kurtarma yöneticisi değiştirebilir.");
    testLimit(actor.user.id);
    const { username, currentPassword } = parse(recoverySchema, req.body);
    if (!await checkPassword(currentPassword, actor.user.passwordHash)) throw new Problem(400, "Mevcut kurtarma şifresi doğrulanamadı.");
    await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config, true);
      if (!user.recovery || user.passwordHash !== actor.user.passwordHash) throw new Problem(409, "Kurtarma hesabı değişti. Yeniden doğrula.");
      if (user.username === username) return;
      if (await existingIdentity(tx, username)) throw new Problem(409, "Yeni kullanıcı adı mevcut bir hesaba ait.");
      await tx.user.update({ where: { id: user.id }, data: { username, version: { increment: 1 } } });
      await tx.session.deleteMany({ where: { userId: user.id, digest: { not: actor.digest } } });
    });
    res.json({ username });
  });

  router.get("/admin/users", async (_req, res) => {
    const actor = principal(res);
    const [row, users, assignable] = await Promise.all([
      db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } }),
      db.user.findMany({ include: { grants: { include: { vault: { select: { name: true } } } } }, orderBy: { displayName: "asc" } }),
      assignableVaults(db, actor.user.id),
    ]);
    res.json({
      ldapEnabled: row.enabled, assignable,
      users: users.map(user => ({
        id: user.id, username: user.username, firstName: user.firstName, lastName: user.lastName, name: user.displayName,
        department: user.department, role: user.role, source: user.source, active: user.active,
        status: accountStatus(user, row.enabled), version: user.version, protected: user.recovery === true,
        mustChangePassword: user.mustChangePassword,
        grants: user.grants.map(grant => ({ vaultId: grant.vaultId, vaultName: grant.vault.name, level: grant.level })),
      })),
    });
  });
  router.post("/admin/users/local", async (req, res) => {
    const actor = principal(res);
    const { password, grants, ...input } = parse(localUserSchema, req.body);
    const initial = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    if (initial.enabled) throw new Problem(409, "LDAP açıkken kullanıcıyı dizinden ekle.");
    const passwordHash = await hashPassword(password);
    const created = await db.$transaction(async tx => {
      const row = await lockPolicy(tx);
      await recheck(tx, actor, row, true);
      if (row.enabled) throw new Problem(409, "LDAP açıkken kullanıcıyı dizinden ekle.");
      const existing = await existingIdentity(tx, input.username);
      if (existing) throw new Problem(409, conflictMessage[collision(existing, row.enabled)]);
      await ensureAssignable(tx, actor.user.id, grants);
      const user = await tx.user.create({
        data: { ...input, displayName: `${input.firstName} ${input.lastName}`, passwordHash, grants: { create: grants } },
      });
      return user.id;
    });
    res.locals.securityTargetId = created;
    res.status(201).json({ id: created });
  });
  router.get("/admin/directory", async (req, res) => {
    const actor = principal(res);
    searchLimit(actor.user.id);
    const query = parse(querySchema, req.query.q);
    const row = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    if (!row.enabled) throw new Problem(409, "Dizin araması için LDAP etkin olmalı.");
    const matches = await directory.search(runtimeDirectory(row, runtime), query);
    const users = await db.user.findMany({ where: { OR: [
      { username: { in: matches.map(user => user.username) } },
      { directoryId: { in: matches.map(user => user.id) } },
    ] } });
    res.json(matches.map(match => candidateSummary(match, users, row.enabled)));
  });
  router.post("/admin/users/directory", async (req, res) => {
    const actor = principal(res);
    searchLimit(actor.user.id);
    const input = parse(directoryUserSchema, req.body);
    const row = await db.directoryConfig.findUniqueOrThrow({ where: { id: 1 } });
    if (!row.enabled) throw new Problem(409, "LDAP kapalıyken yerel kullanıcı oluştur.");
    const selected = await directory.find(runtimeDirectory(row, runtime), input.username);
    if (!selected || selected.id !== input.directoryId) throw new Problem(409, "Dizin kullanıcısının kimliği değişti. Tekrar ara.");
    if (selected.disabled) throw new Problem(409, "Hesap dizinde devre dışı.");
    const id = await db.$transaction(async tx => {
      const current = await lockPolicy(tx);
      await recheck(tx, actor, current, true);
      if (!current.enabled || current.version !== row.version) throw new Problem(409, "Dizin ayarları değişti. Tekrar ara.");
      const existing = await existingIdentity(tx, input.username, selected.id);
      if (existing) throw new Problem(409, conflictMessage[collision(existing, current.enabled)]);
      await ensureAssignable(tx, actor.user.id, input.grants);
      const user = await tx.user.create({
        data: {
          username: selected.username, firstName: selected.firstName, lastName: selected.lastName, displayName: selected.displayName,
          department: selected.department, source: "LDAP", directoryId: selected.id, role: input.role, grants: { create: input.grants },
        },
      });
      return user.id;
    });
    res.locals.securityTargetId = id;
    res.status(201).json({ id });
  });
  router.patch("/admin/users/:id", async (req, res) => {
    const actor = principal(res);
    const { version, active, role, grants, firstName, lastName } = parse(userUpdateSchema, req.body);
    const id = String(req.params.id);
    await db.$transaction(async tx => {
      const row = await lockPolicy(tx);
      await recheck(tx, actor, row, true);
      const target = await tx.user.findUnique({ where: { id }, include: { grants: true } });
      if (!target) throw new Problem(404, "Kullanıcı bulunamadı.");
      if (target.recovery || target.id === actor.user.id) throw new Problem(403, "Korumalı hesabı veya kendi hesabını bu ekrandan değiştiremezsin.");
      if (target.version !== version) throw new Problem(409, "Kullanıcı başka bir oturumda değişti. Listeyi yenile.");
      if (target.source === "LDAP" && (firstName !== undefined || lastName !== undefined)) throw new Problem(400, "Dizin ad bilgileri Active Directory’de yönetilir.");
      const manageable = await ensureAssignable(tx, actor.user.id, grants);
      const requested = new Map(grants.map(grant => [grant.vaultId, grant.level]));
      const removing = target.grants.filter(grant => grant.level === "MANAGE" && (!active || (manageable.includes(grant.vaultId) && requested.get(grant.vaultId) !== "MANAGE"))).map(grant => grant.vaultId);
      await protectVaultManagers(tx, target.id, removing);
      const names = { firstName: firstName ?? target.firstName, lastName: lastName ?? target.lastName };
      await tx.user.update({ where: { id }, data: {
        active, role, version: { increment: 1 },
        ...(target.source === "LOCAL" && { ...names, displayName: `${names.firstName} ${names.lastName}` }),
      } });
      const before = target.grants.filter(grant => manageable.includes(grant.vaultId));
      const grantsChanged = before.length !== grants.length || before.some(grant => requested.get(grant.vaultId) !== grant.level);
      if (grantsChanged) {
        await tx.grant.deleteMany({ where: { userId: id, vaultId: { in: manageable } } });
        await tx.grant.createMany({ data: grants.map(grant => ({ ...grant, userId: id })) });
      }
      if (target.active && !active) await tx.session.deleteMany({ where: { userId: id } });
    });
    res.sendStatus(204);
  });
  router.post("/admin/users/:id/reset-password", async (req, res) => {
    const actor = principal(res);
    testLimit(actor.user.id);
    const { temporaryPassword } = parse(resetSchema, req.body);
    const id = String(req.params.id);
    const passwordHash = await hashPassword(temporaryPassword);
    await db.$transaction(async tx => {
      const row = await lockPolicy(tx);
      await recheck(tx, actor, row, true);
      const target = await tx.user.findUnique({ where: { id }, include: { grants: true } });
      if (!target) throw new Problem(404, "Kullanıcı bulunamadı.");
      if (target.recovery || target.id === actor.user.id || target.source !== "LOCAL" || target.role === "ADMIN") throw new Problem(403, "Bu hesabın şifresi burada sıfırlanamaz.");
      const actorGrants = await tx.grant.findMany({ where: { userId: actor.user.id } });
      const levels = new Map(actorGrants.map(grant => [grant.vaultId, grant.level]));
      for (const grant of target.grants) {
        if (!levels.has(grant.vaultId)) throw new Problem(403, "Hesabın eriştiği tüm kasalarda en az eşdeğer yetkin olmalı.");
        requireLevel(levels.get(grant.vaultId), grant.level);
      }
      await tx.user.update({ where: { id }, data: { passwordHash, mustChangePassword: true, version: { increment: 1 } } });
      await tx.session.deleteMany({ where: { userId: id } });
    });
    res.sendStatus(204);
  });

  router.get("/admin/users/:id/removal", async (req, res) => {
    const actor = principal(res);
    const result = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config, true);
      if (!isSuperadmin(user)) throw new Problem(403, "Kullanıcı silmek için korumalı süperadmin yetkisi gerekli.");
      const target = await tx.user.findUnique({ where: { id: String(req.params.id) }, include: { grants: { include: { vault: { select: { name: true } } } } } });
      if (!target) throw new Problem(404, "Kullanıcı bulunamadı.");
      if (target.recovery || target.id === user.id) throw new Problem(403, "Korumalı hesap veya kendi hesabın silinemez.");
      const [personalEntries, sharedEntries, sessions] = await Promise.all([
        tx.personalEntry.count({ where: { ownerId: target.id } }),
        tx.entry.count({ where: { updatedById: target.id } }),
        tx.session.count({ where: { userId: target.id } }),
      ]);
      return { username: target.username, version: target.version, personalEntries, sharedEntries, sessions,
        grants: target.grants.map(grant => ({ name: grant.vault.name, level: grant.level })), canRemove: personalEntries === 0 };
    });
    res.json(result);
  });
  router.delete("/admin/users/:id", async (req, res) => {
    const actor = principal(res);
    const input = parse(schema.strictObject({ version: schema.number().int().positive(), username: schema.string().min(1).max(128) }), req.body);
    const id = String(req.params.id);
    await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config, true);
      if (!isSuperadmin(user)) throw new Problem(403, "Kullanıcı silmek için korumalı süperadmin yetkisi gerekli.");
      const target = await tx.user.findUnique({ where: { id } });
      if (!target) throw new Problem(404, "Kullanıcı bulunamadı.");
      if (target.recovery || target.id === user.id) throw new Problem(403, "Korumalı hesap veya kendi hesabın silinemez.");
      if (target.version !== input.version || target.username !== input.username) throw new Problem(409, "Kullanıcı değişti. Silme önizlemesini yeniden aç.");
      if (await tx.personalEntry.count({ where: { ownerId: id } })) throw new Problem(409, "Kişisel kaydı bulunan kullanıcı silinemez. Kullanıcı kendi kayıtlarını dışa aktarıp kaldırabilir veya hesabı pasifleştirebilirsin.");
      // Preserve ciphertext, version and updatedAt; only detach the deleted identity.
      await tx.$executeRaw`UPDATE "Entry" SET "updatedById" = ${user.id} WHERE "updatedById" = ${id}`;
      await tx.session.deleteMany({ where: { userId: id } });
      await tx.grant.deleteMany({ where: { userId: id } });
      await tx.user.delete({ where: { id } });
    });
    res.sendStatus(204);
  });

}
