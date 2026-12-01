import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, rename, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { randomBytes } from "node:crypto";
import type { RequestHandler } from "express";

export type SecurityEvent = {
  time: string; event: string; outcome: "success" | "failure"; status: number;
  actorId?: string; breakGlass?: boolean; targetId?: string; vaultId?: string;
};
export type SecurityLog = { write(event: SecurityEvent): void; flush(): Promise<void>; close(): Promise<void> };

// Fields come from this allowlist, never request/response bodies, query strings or headers.
const safeId = (value: unknown) => typeof value === "string" && /^[a-zA-Z0-9-]{1,80}$/.test(value) ? value : undefined;
function serialize(event: SecurityEvent) {
  return JSON.stringify({
    time: event.time, event: event.event.replace(/[^a-z._]/g, "").slice(0, 80),
    outcome: event.outcome, status: event.status,
    actorId: safeId(event.actorId), breakGlass: event.breakGlass === true || undefined,
    targetId: safeId(event.targetId), vaultId: safeId(event.vaultId),
  }) + "\n";
}

export async function createSecurityLog(directory: string, options: { maxBytes?: number; archives?: number; retentionDays?: number; now?: () => Date } = {}): Promise<SecurityLog> {
  const root = resolve(directory);
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const archives = options.archives ?? 4;
  const retentionMs = (options.retentionDays ?? 30) * 86400000;
  const now = options.now ?? (() => new Date());
  await mkdir(root, { recursive: true, mode: 0o700 });
  if ((await lstat(root)).isSymbolicLink()) throw new Error("Güvenlik log dizini sembolik bağlantı olamaz.");
  const current = join(root, "security.jsonl");
  async function openFile() {
    try {
      const stat = await lstat(current);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error("Güvenlik log dosyası geçersiz.");
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
    return open(current, constants.O_CREAT | constants.O_APPEND | constants.O_WRONLY | (constants.O_NOFOLLOW ?? 0), 0o600);
  }
  const archivePattern = /^security-\d+-[a-f0-9]+\.jsonl$/;
  async function prune() {
    const files = await Promise.all((await readdir(root)).filter(name => archivePattern.test(name)).map(async name => ({ name, stat: await lstat(join(root, name)) })));
    files.sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs || b.name.localeCompare(a.name));
    for (const [index, file] of files.entries()) {
      if (index >= archives || file.stat.mtimeMs < now().getTime() - retentionMs) await unlink(join(root, file.name));
    }
  }
  await prune();
  let file = await openFile();
  let stat = await file.stat();
  let bytes = stat.size;
  let day = stat.mtime.toISOString().slice(0, 10);
  let pending = 0;
  const rotate = async () => {
    await file.close();
    await rename(current, join(root, `security-${now().getTime()}-${randomBytes(8).toString("hex")}.jsonl`));
    file = await openFile();
    bytes = 0;
    await prune();
  };
  if (bytes && day !== now().toISOString().slice(0, 10)) await rotate();
  let queue = Promise.resolve();
  let warned = false;
  return {
    write(event) {
      if (pending >= 1024) {
        if (!warned) console.error("Güvenlik log kuyruğu dolu; bazı olaylar yazılamadı.");
        warned = true;
        return;
      }
      const line = serialize(event);
      pending++;
      queue = queue.then(async () => {
        const today = now().toISOString().slice(0, 10);
        if (bytes > 0 && (bytes + Buffer.byteLength(line) > maxBytes || day !== today)) {
          await rotate();
        }
        day = today;
        await file.write(line);
        bytes += Buffer.byteLength(line);
      }).catch(() => {
        // Error objects may contain filesystem paths; do not emit them.
        console.error("Güvenlik logu yazılamadı. Log dizini erişimini ve disk alanını kontrol edin.");
      }).finally(() => { pending--; if (pending === 0) warned = false; });
    },
    async flush() { await queue; await file.sync(); },
    async close() { await queue; await file.close(); },
  };
}

const routes: [string, RegExp, string][] = [
  ["POST", /^\/auth\/login\/?$/, "auth.login"],
  ["POST", /^\/auth\/logout\/?$/, "auth.logout"],
  ["POST", /^\/auth\/password\/?$/, "auth.password_change"],
  ["PUT", /^\/admin\/ldap\/recovery\/?$/, "auth.recovery_update"],
  ["PUT", /^\/admin\/ldap\/?$/, "directory.config_update"],
  ["POST", /^\/admin\/ldap\/test\/?$/, "directory.connection_test"],
  ["POST", /^\/admin\/users\/(local|directory)\/?$/, "user.create"],
  ["PATCH", /^\/admin\/users\/([^/]+)\/?$/, "user.update"],
  ["DELETE", /^\/admin\/users\/([^/]+)\/?$/, "user.delete"],
  ["POST", /^\/admin\/users\/([^/]+)\/reset-password\/?$/, "user.password_reset"],
  ["POST", /^\/admin\/vaults\/?$/, "vault.create"],
  ["PATCH", /^\/vaults\/([^/]+)\/?$/, "vault.update"],
  ["DELETE", /^\/vaults\/([^/]+)\/?$/, "vault.delete"],
  ["PUT", /^\/vaults\/([^/]+)\/access\/?$/, "vault.access_update"],
  ["POST", /^\/personal\/(export|import)\/?$/, "personal.transfer"],
  ["POST", /^\/vaults\/[^/]+\/export\.xlsx\/?$/, "vault.excel_export"],
  ["POST", /^\/personal\/export\.xlsx\/?$/, "personal.excel_export"],
  ["POST", /^\/(?:vaults\/[^/]+|personal)\/entries\/?$/, "entry.create"],
  ["POST", /^\/vaults\/[^/]+\/entries\/[^/]+\/duplicate\/?$/, "entry.duplicate"],
  ["PATCH", /^\/(?:vaults\/[^/]+|personal)\/entries\/[^/]+\/?$/, "entry.update"],
  ["DELETE", /^\/(?:vaults\/[^/]+|personal)\/entries\/[^/]+\/?$/, "entry.delete"],
  ["PATCH", /^\/(?:vaults\/[^/]+|personal)\/entries\/[^/]+\/archive\/?$/, "entry.archive_update"],
  ["POST", /^\/(?:vaults\/[^/]+|personal)\/entries\/[^/]+\/secrets\/[^/]+\/(reveal|copy)\/?$/, "entry.secret_access"],
];

export function securityEvents(log?: SecurityLog): RequestHandler {
  return (req, res, next) => {
    if (!log) return next();
    const path = req.path;
    const route = routes.find(([method, pattern]) => method === req.method && pattern.test(path.toLowerCase()));
    res.once("finish", () => {
      // Also record rejected access to protected routes, without recording attacker-controlled paths.
      if (!route && ![401, 403, 429].includes(res.statusCode)) return;
      const actor = res.locals.auth?.user ?? res.locals.securityActor;
      const parts = path.split("/");
      let event = route?.[2] ?? "access.denied";
      if (event === "personal.transfer") event = path.toLowerCase().replace(/\/$/, "") === "/personal/export" ? "personal.export" : "personal.import";
      const target = parts[1]?.toLowerCase() === "admin" && parts[2]?.toLowerCase() === "users" ? parts[3] : parts[1]?.toLowerCase() === "personal" && parts[2]?.toLowerCase() === "entries" ? parts[3] : parts[1]?.toLowerCase() === "vaults" && parts[3]?.toLowerCase() === "entries" ? parts[4] : undefined;
      log.write({ time: new Date().toISOString(), event, outcome: res.statusCode < 400 ? "success" : "failure", status: res.statusCode,
        actorId: actor?.id, breakGlass: actor?.recovery === true,
        targetId: safeId(res.locals.securityTargetId) ?? (["local", "directory"].includes(target ?? "") ? undefined : safeId(target)),
        vaultId: parts[1]?.toLowerCase() === "vaults" ? safeId(parts[2]) : undefined });
    });
    next();
  };
}
