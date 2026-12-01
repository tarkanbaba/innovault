import type { IconName } from "../components/ui";

export type Level = "READ" | "WRITE" | "MANAGE";
export type Role = "ADMIN" | "MEMBER";
export type Source = "LOCAL" | "LDAP";
export type AccountStatus = "active" | "inactive" | "dormant";
export const levelNames: Record<Level, string> = { READ: "Okuma", WRITE: "Yazma", MANAGE: "Kasa yönetimi" };
export const roleNames: Record<Role, string> = { ADMIN: "Sistem yöneticisi", MEMBER: "Üye" };
export const sourceNames: Record<Source, string> = { LOCAL: "Yerel", LDAP: "Active Directory / LDAP" };
export const statusNames: Record<AccountStatus, string> = { active: "Aktif", inactive: "Pasif", dormant: "Uyuyan" };

export type Grant = { vaultId: string; level: Level };
export type Session = {
  csrf: string;
  user: { id: string; username: string; name: string; role: Role; source: Source; protected: boolean; mustChangePassword: boolean };
};
export type Mode = { enabled: boolean; preview: boolean; ldapTestOnly?: boolean };
export type Vault = { id: string; name: string; description: string; icon: IconName; level: Level };
export type User = Omit<Session["user"], "mustChangePassword"> & {
  firstName: string; lastName: string; department?: string | null; active: boolean; status: AccountStatus; version: number;
  mustChangePassword: boolean; grants: (Grant & { vaultName: string })[];
};
export type UsersData = { users: User[]; assignable: { id: string; name: string }[]; ldapEnabled: boolean };
export type Candidate = {
  id: string; username: string; name: string; department?: string; disabled: boolean; conflict: AccountStatus | "protected" | null;
};
export type DirectoryConfig = {
  enabled: boolean; host: string; port: number; secondaryHost: string; secondaryPort: number; timeoutMs: number;
  hostScheme?: "ldap" | "ldaps"; secondaryScheme?: "ldap" | "ldaps";
  baseDN: string; searchBase: string; bindDN: string; userAttribute: string; objectClass: string; startTLS: boolean; ca: string;
  version: number; bindPasswordPresent: boolean; recoveryUsername: string; signedOut?: boolean;
};

let csrf: string | undefined;
export const setSessionToken = (value?: string) => { csrf = value; };
export class ApiError extends Error {
  constructor(public status: number, message: string, public fields?: Record<string, string>) { super(message); }
}
export const messageOf = (error: unknown) => error instanceof Error ? error.message : "İşlem tamamlanamadı.";

async function request(path: string, { method = "GET", data, signal }: {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"; data?: unknown; signal?: AbortSignal;
} = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (method !== "GET") {
    headers["X-Kasa-Request"] = "1";
    if (csrf) headers["X-Kasa-CSRF"] = csrf;
    if (data !== undefined) headers["Content-Type"] = "application/json";
  }
  let response: Response;
  try {
    response = await fetch(`${process.env.NEXT_PUBLIC_KASA_API_PATH}${path}`, {
      method, headers, body: data === undefined ? undefined : JSON.stringify(data), signal, cache: "no-store",
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new ApiError(503, "Kasa API’sine ulaşılamadı.");
  }
  if (!response.ok) {
    if (response.status === 401 && !["/auth/login", "/auth/session"].includes(path)) {
      window.dispatchEvent(new Event("kasa-session-ended"));
    }
    const detail = await response.json().catch(() => undefined);
    throw new ApiError(response.status, detail?.message || "Kasa API’si işlemi tamamlayamadı.", detail?.fields);
  }
  return response;
}

export async function api<T>(path: string, options: Parameters<typeof request>[1] = {}): Promise<T> {
  const response = await request(path, options);
  return response.status === 204 ? undefined as T : await response.json() as T;
}

export async function downloadExcel(path: string, data: unknown, filename: string) {
  const response = await request(path, { method: "POST", data });
  if (!response.headers.get("content-type")?.includes("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")) throw new ApiError(502, "Excel dosyası hazırlanamadı.");
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
