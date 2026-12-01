import { z } from "zod";
import type { Router } from "express";
import type { PrismaClient } from "./generated/client.js";
import { principal, recheck } from "./auth.js";
import { isSuperadmin, Problem } from "./policy.js";
import { lockPolicy } from "./runtime.js";
import { parse } from "./validation.js";

const selection = z.strictObject({ favorite: z.boolean() });

export function favoriteRoutes(router: Router, db: PrismaClient) {
  router.get("/favorites", async (_req, res) => {
    const actor = principal(res);
    const result = await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config);
      const items = await tx.favorite.findMany({ where: { userId: user.id, OR: [
        { entry: { archived: false, ...(isSuperadmin(user) ? {} : { vault: { grants: { some: { userId: user.id } } } }) } },
        { personalEntry: { ownerId: user.id, archived: false } },
      ] }, select: { entryId: true, personalEntryId: true } });
      return { shared: items.flatMap(item => item.entryId ? [item.entryId] : []), personal: items.flatMap(item => item.personalEntryId ? [item.personalEntryId] : []) };
    });
    res.json(result);
  });
  router.put("/favorites/:scope/:id", async (req, res) => {
    const actor = principal(res);
    const scope = String(req.params.scope);
    const id = String(req.params.id);
    if (!["shared", "personal"].includes(scope)) throw new Problem(404, "Kayıt bulunamadı.");
    const { favorite } = parse(selection, req.body);
    await db.$transaction(async tx => {
      const config = await lockPolicy(tx);
      const user = await recheck(tx, actor, config);
      const target = scope === "personal"
        ? await tx.personalEntry.findFirst({ where: { id, ownerId: user.id, ...(favorite && { archived: false }) }, select: { id: true } })
        : await tx.entry.findFirst({ where: { id, ...(favorite && { archived: false }), ...(isSuperadmin(user) ? {} : { vault: { grants: { some: { userId: user.id } } } }) }, select: { id: true } });
      if (!target) throw new Problem(404, "Kayıt bulunamadı.");
      const where = { userId: user.id, ...(scope === "personal" ? { personalEntryId: id } : { entryId: id }) };
      if (favorite) await tx.favorite.createMany({ data: [where], skipDuplicates: true });
      else await tx.favorite.deleteMany({ where });
    });
    res.sendStatus(204);
  });
}
