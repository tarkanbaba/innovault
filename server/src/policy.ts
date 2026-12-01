import type { Level, Source, User } from "./generated/client.js";

export class Problem extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) {
    super(message);
  }
}

export function isSuperadmin(user: Pick<User, "source" | "recovery" | "role" | "active">) {
  return user.source === "LOCAL" && user.recovery === true && user.role === "ADMIN" && user.active;
}

type Identity = Pick<User, "active" | "source" | "recovery">;
export function matchesMode(user: Identity, enabled: boolean) {
  return user.source === (enabled ? "LDAP" : "LOCAL") || (user.source === "LOCAL" && user.recovery === true);
}

export function canAccess(user: Identity, enabled: boolean) {
  return user.active && matchesMode(user, enabled);
}

export function accountStatus(user: Identity, enabled: boolean) {
  return !matchesMode(user, enabled) ? "dormant" : user.active ? "active" : "inactive";
}

export function modeSource(enabled: boolean): Source {
  return enabled ? "LDAP" : "LOCAL";
}

export function requireLevel(actual: Level | undefined, requested: Level) {
  if (!actual) throw new Problem(404, "Kasa veya kayıt bulunamadı.");
  if (["READ", "WRITE", "MANAGE"].indexOf(actual) < ["READ", "WRITE", "MANAGE"].indexOf(requested)) {
    throw new Problem(403, "Bu kasa işlemi için yetkin yok.");
  }
}

export const normalizeUsername = (input: string) => input.trim().normalize("NFKC").toLowerCase();
