import { X509Certificate } from "node:crypto";
import { isIP } from "node:net";
import { z } from "zod";
import { normalizeUsername, Problem } from "./policy.js";

const text = (length: number) => z.string().trim().max(length);
export const username = text(128).transform(normalizeUsername).pipe(z.string().min(1).max(128).regex(/^[\p{L}\p{N}_.@-]+$/u));
const secret = z.string().max(512);
export const newPassword = secret.min(12);
const name = text(100).min(1);
export const level = z.enum(["READ", "WRITE", "MANAGE"]);
const role = z.enum(["ADMIN", "MEMBER"]);
const vaultId = text(70).min(1).regex(/^[a-z0-9-]+$/);
export const grantsSchema = z.array(z.strictObject({ vaultId, level })).max(100).refine(
  grants => new Set(grants.map(grant => grant.vaultId)).size === grants.length,
  "Her kasa bir kez seçilmeli.",
);
const authority = { role, grants: grantsSchema };
export const localUserSchema = z.strictObject({
  ...authority, username, firstName: name, lastName: name, password: newPassword, mustChangePassword: z.boolean(),
});
export const directoryUserSchema = z.strictObject({
  ...authority, username, directoryId: text(130).min(1),
});
export const userUpdateSchema = z.strictObject({
  ...authority, version: z.number().int().positive(), active: z.boolean(), firstName: name.optional(), lastName: name.optional(),
});
export const loginSchema = z.strictObject({ username, password: secret.min(1) });
export const passwordSchema = z.strictObject({ currentPassword: secret.min(1), newPassword });
export const recoverySchema = z.strictObject({ username, currentPassword: secret.min(1) });
export const resetSchema = z.strictObject({ temporaryPassword: newPassword });
export const querySchema = text(100).min(2);

const host = text(253).toLowerCase().refine(value => !value || isIP(value) > 0 || /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(?:\.(?!-)[a-z0-9-]{1,63}(?<!-))*$/.test(value),
  "Sunucu adresi yalnızca bir DNS adı veya IP adresi olmalı.");
const port = z.number().int().min(1).max(65535);
const attribute = text(64).min(1).regex(/^[a-z][a-z0-9-]*$/i);
const ca = text(24000).refine(value => {
  if (!value) return true;
  const certificates = value.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
  if (!certificates || certificates.join("").replace(/\s/g, "") !== value.replace(/\s/g, "")) return false;
  try {
    return certificates.every(certificate => new X509Certificate(certificate).ca);
  } catch {
    return false;
  }
}, "PEM biçiminde geçerli bir CA sertifikası veya zinciri gir.");

export const settingsSchema = z.strictObject({
  host, port, secondaryHost: host, secondaryPort: port, baseDN: text(2000), searchBase: text(2000),
  hostScheme: z.enum(["ldap", "ldaps"]).optional(), secondaryScheme: z.enum(["ldap", "ldaps"]).optional(),
  bindDN: text(2000), userAttribute: attribute, objectClass: attribute,
  timeoutMs: z.number().int().min(1000).max(30000), startTLS: z.boolean(), ca,
});
const configFields = settingsSchema.extend({
  enabled: z.boolean(), version: z.number().int().positive(), bindPassword: secret.optional(),
});

const hostHelp = "Sunucu adresine DNS adı, IP adresi veya ldaps://sunucu:636 gibi bir adres gir.";

function directoryEndpoint(input: string) {
  if (!input || isIP(input)) return { host: input.toLowerCase() };
  const match = /^(?:(ldaps?):\/\/)?(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(?::([0-9]{1,5}))?(\/?)$/i.exec(input);
  if (!match) return undefined;
  const [, scheme, address, suppliedPort, slash] = match;
  if (!scheme && slash) return undefined;
  const host = address.toLowerCase().replace(/^\[(.*)\]$/, "$1");
  if (address.startsWith("[") && isIP(host) !== 6) return undefined;
  return {
    host,
    port: suppliedPort ? Number(suppliedPort) : undefined,
    scheme: scheme?.toLowerCase() as "ldap" | "ldaps" | undefined,
  };
}

export const configSchema = configFields.extend({
  host: text(320), secondaryHost: text(320), port: z.number(), secondaryPort: z.number(),
}).transform<z.input<typeof configFields>>((input, context) => {
  const primary = directoryEndpoint(input.host);
  const secondary = directoryEndpoint(input.secondaryHost);
  if (!primary || !secondary) {
    context.addIssue({ code: "custom", path: [!primary ? "host" : "secondaryHost"], message: hostHelp });
    return z.NEVER;
  }
  const { hostScheme: savedHostScheme, secondaryScheme: savedSecondaryScheme, ...values } = input;
  const hostScheme = primary.scheme ?? savedHostScheme;
  const secondaryScheme = secondary.host ? secondary.scheme ?? savedSecondaryScheme : undefined;
  return {
    ...values,
    host: primary.host, ...(hostScheme && { hostScheme }),
    port: primary.port ?? (input.port || (hostScheme ? hostScheme === "ldap" ? 389 : 636 : 0)),
    secondaryHost: secondary.host, ...(secondaryScheme && { secondaryScheme }),
    secondaryPort: secondary.port ?? (input.secondaryPort || (secondaryScheme === "ldap" ? 389 : 636)),
  };
}).pipe(configFields);
export type DirectorySettings = z.infer<typeof settingsSchema>;
export const defaultSettings: DirectorySettings = {
  host: "", port: 636, secondaryHost: "", secondaryPort: 636, baseDN: "", searchBase: "", bindDN: "",
  userAttribute: "sAMAccountName", objectClass: "user", timeoutMs: 5000, startTLS: false, ca: "",
};

export const entryKinds = ["Veritabanı", "Web erişimi", "Sunucu hesabı", "SSH anahtarı", "Uygulama hesabı", "Güvenli not"] as const;
export const fieldsByKind = {
  Veritabanı: ["password", "host", "port", "service", "tns", "notes"],
  "Uygulama hesabı": ["password", "token", "url", "notes"],
  "Sunucu hesabı": ["host", "port", "password", "notes"],
  "Güvenli not": ["notes"],
  "Web erişimi": ["url", "protocol", "host", "port", "path", "password", "notes"],
  "SSH anahtarı": ["host", "port", "privateKey", "publicKey", "passphrase", "fingerprint", "notes"],
} as const;
export const entrySecrets = z.strictObject({
  password: z.string().max(4096).optional(), token: z.string().max(4096).optional(),
  host: text(255).optional(), port: text(5).optional(), service: text(255).optional(),
  url: text(2048).optional(), tns: z.string().max(16000).optional(), notes: z.string().max(16000).optional(),
  protocol: z.enum(["http", "https"]).optional(), path: text(1800).optional(),
  privateKey: z.string().max(24000).optional(), publicKey: text(12000).optional(),
  passphrase: z.string().max(4096).optional(), fingerprint: text(255).optional(),
});
export const entrySchema = z.strictObject({
  title: text(100).min(1), kind: z.enum(entryKinds), environment: z.enum(["Üretim", "Test", "Geliştirme"]),
  username: text(255).optional(), tags: z.array(text(60).min(1)).max(30), secrets: entrySecrets,
  removed: z.array(z.enum(["password", "token", "host", "port", "service", "url", "tns", "notes",
    "protocol", "path", "privateKey", "publicKey", "passphrase", "fingerprint"])).max(16),
  version: z.number().int().min(0),
});
export const archiveSchema = z.strictObject({ archived: z.boolean(), version: z.number().int().positive() });
export const deleteEntrySchema = z.strictObject({ version: z.number().int().positive() });
export const vaultGrantSchema = z.strictObject({ userId: z.uuid(), level: level.nullable() });
const vaultInfoSchema = z.strictObject({ name: text(100).min(1), description: text(300) });
export const createVaultSchema = vaultInfoSchema.extend({ managerId: z.uuid().optional() });
export const updateVaultSchema = vaultInfoSchema.extend({ previous: vaultInfoSchema });

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.infer<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const issue = result.error.issues[0];
    if (Object.is(schema, configSchema)) {
      const field = String(issue.path[0]);
      const labels: Record<string, string> = {
        host: "Birincil sunucu adresi", secondaryHost: "İkincil sunucu adresi",
        port: "Birincil port", secondaryPort: "İkincil port", timeoutMs: "Bağlantı zaman aşımı", ca: "CA sertifikası",
        userAttribute: "Kullanıcı adı niteliği", objectClass: "Kullanıcı nesne sınıfı",
        baseDN: "Base DN", searchBase: "Arama tabanı", bindDN: "Servis hesabı Bind DN", bindPassword: "Bind şifresi",
      };
      const explanation = issue.code === "custom" ? issue.message
        : field === "port" || field === "secondaryPort" ? "1 ile 65535 arasında bir tam sayı gir."
        : field === "timeoutMs" ? "1000 ile 30000 ms arasında bir tam sayı gir."
        : field === "host" || field === "secondaryHost" ? hostHelp : "Alanı kontrol et.";
      throw new Problem(400, `${labels[field] ?? "LDAP ayarları"}. ${explanation}`);
    }
    const fields = Object.fromEntries(result.error.issues.filter(item => item.path.length).map(item => [String(item.path.at(-1)), "Bu alanın değerini ve uzunluğunu kontrol et."]));
    throw new Problem(400, `Geçersiz değer${issue.path.length ? ` (${String(issue.path[0])})` : ""}. Alanları kontrol et.`, fields);
  }
  return result.data;
}
