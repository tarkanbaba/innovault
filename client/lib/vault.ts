export const kinds = ["Veritabanı", "Web erişimi", "Sunucu hesabı", "SSH anahtarı", "Güvenli not"] as const;
export const environments = ["Üretim", "Test", "Geliştirme"] as const;
export type Kind = (typeof kinds)[number] | "Uygulama hesabı" | "Hesap / Parola";
export type Environment = (typeof environments)[number] | "Kişisel";
export type Field = "password" | "token" | "url" | "host" | "port" | "service" | "tns" | "notes"
  | "protocol" | "path" | "privateKey" | "publicKey" | "passphrase" | "fingerprint";

export type Entry = {
  id: string; vault: string; title: string; kind: Kind; environment: Environment;
  tags: string[]; username?: string | null; updatedBy: string; updatedAt: string; version: number; archived?: boolean;
  fields?: Field[];
  values?: Partial<Record<Field, string>>;
};
export type EntryMutation = Pick<Entry, "title" | "kind" | "environment" | "tags" | "version"> & {
  username?: string;
  secrets: Partial<Record<Field, string>>;
  removed: Field[];
};

export const fieldLabels: Record<Field, string> = {
  password: "Şifre", token: "Token", url: "Bağlantı URL’si", host: "Sunucu adresi", port: "Port",
  service: "Veritabanı / servis adı", tns: "TNS bilgisi", notes: "Notlar",
  protocol: "Protokol", path: "URL yolu", privateKey: "Özel anahtar", publicKey: "Açık anahtar",
  passphrase: "Anahtar parolası", fingerprint: "Parmak izi",
};
export const fieldsByKind: Record<Kind, Field[]> = {
  "Hesap / Parola": ["password", "url", "notes"],
  Veritabanı: ["password", "host", "port", "service", "tns", "notes"],
  "Uygulama hesabı": ["password", "token", "url", "notes"],
  "Sunucu hesabı": ["host", "port", "password", "notes"],
  "Güvenli not": ["notes"],
  "Web erişimi": ["password", "url", "protocol", "host", "port", "path", "notes"],
  "SSH anahtarı": ["host", "port", "privateKey", "publicKey", "passphrase", "fingerprint", "notes"],
};
