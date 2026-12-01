import { isIP } from "node:net";
import { checkServerIdentity, type ConnectionOptions } from "node:tls";
import { Client, InvalidCredentialsError, SizeLimitExceededError, type Entry } from "ldapts";
import { normalizeUsername, Problem } from "./policy.js";
import type { DirectorySettings } from "./validation.js";

export type RuntimeDirectory = DirectorySettings & { bindPassword: string };
export type Candidate = {
  id: string; username: string; displayName: string; firstName: string; lastName: string;
  department?: string; disabled: boolean;
};
export interface Directory {
  test(config: RuntimeDirectory): Promise<"primary" | "secondary">;
  search(config: RuntimeDirectory, query: string): Promise<Candidate[]>;
  find(config: RuntimeDirectory, username: string): Promise<Candidate | undefined>;
  authenticate(config: RuntimeDirectory, username: string, id: string, password: string): Promise<boolean>;
}

type Endpoint = { host: string; port: number; kind: "primary" | "secondary"; scheme?: "ldap" | "ldaps" };
const endpoints = (config: DirectorySettings): Endpoint[] => [
  { host: config.host, port: config.port, kind: "primary", scheme: config.hostScheme },
  ...(config.secondaryHost ? [{ host: config.secondaryHost, port: config.secondaryPort, kind: "secondary" as const, scheme: config.secondaryScheme }] : []),
];
export function directoryTransport(config: DirectorySettings, kind: Endpoint["kind"]): "ldap" | "starttls" | "ldaps" {
  const scheme = kind === "primary" ? config.hostScheme : config.secondaryScheme;
  if (scheme === "ldaps") return "ldaps";
  if (config.startTLS) return "starttls";
  return scheme ?? "ldaps";
}
const endpointKey = ({ host, port }: Endpoint) => `${isIP(host) === 6 ? `[${host}]` : host}:${port}`;
export function validateDirectory(config: RuntimeDirectory, allowed: ReadonlySet<string>) {
  if (!config.host || !config.baseDN || !config.bindDN || !config.bindPassword) {
    throw new Problem(400, "Birincil sunucu, Base DN ve servis hesabı bilgileri gerekli.");
  }
  if (!endpoints(config).every(endpoint => allowed.has(endpointKey(endpoint)))) {
    throw new Problem(400, "Dizin uç noktası bu sunucunun izin listesinde bulunmuyor.");
  }
}

const escapeFilter = (value: string) => value.replace(/[\\*()\0]/g, character => `\\${character.charCodeAt(0).toString(16).padStart(2, "0")}`);
const first = (entry: Entry, name: string) => {
  const key = Object.keys(entry).find(key => key.toLowerCase() === name.toLowerCase());
  const value = key ? entry[key] : undefined;
  return Array.isArray(value) ? value[0] : value;
};
const string = (entry: Entry, key: string) => String(first(entry, key) ?? "").trim();

function candidate(entry: Entry, config: RuntimeDirectory): Candidate | undefined {
  const guid = first(entry, "objectGUID");
  const uuid = string(entry, "entryUUID");
  const id = Buffer.isBuffer(guid) && guid.length === 16 ? `ad:${guid.toString("hex")}`
    : /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(uuid) ? `ldap:${uuid.toLowerCase()}` : "";
  const username = normalizeUsername(string(entry, config.userAttribute));
  if (!username || !id || !/^[\p{L}\p{N}_.@-]{1,128}$/u.test(username)) return undefined;
  return {
    id, username, displayName: (string(entry, "displayName") || string(entry, "cn") || username).slice(0, 200),
    firstName: string(entry, "givenName").slice(0, 100), lastName: string(entry, "sn").slice(0, 100),
    department: string(entry, "department").slice(0, 150) || undefined,
    disabled: (Number(string(entry, "userAccountControl")) & 2) !== 0 || /^true$/i.test(string(entry, "nsAccountLock")),
  };
}

async function bind(config: RuntimeDirectory, endpoint: Endpoint, dn: string, password: string) {
  const transport = directoryTransport(config, endpoint.kind);
  const tls: ConnectionOptions = {
    rejectUnauthorized: true, minVersion: "TLSv1.2",
    servername: isIP(endpoint.host) ? undefined : endpoint.host,
    checkServerIdentity: (_hostname, certificate) => checkServerIdentity(endpoint.host, certificate),
    ca: config.ca || undefined,
  };
  const client = new Client({
    url: `${transport === "ldaps" ? "ldaps" : "ldap"}://${endpointKey(endpoint)}`,
    timeout: config.timeoutMs, connectTimeout: config.timeoutMs,
    tlsOptions: transport === "ldaps" ? tls : undefined,
    strictDN: true,
  });
  try {
    if (transport === "starttls") await client.startTLS(tls);
    await client.bind(dn, password);
    return client;
  } catch (err) {
    await client.unbind().catch(() => undefined);
    throw err;
  }
}

async function service<T>(config: RuntimeDirectory, run: (client: Client, endpoint: Endpoint) => Promise<T>): Promise<T> {
  let certificateProblem: string | undefined;
  for (const endpoint of endpoints(config)) {
    let client: Client | undefined;
    try {
      client = await bind(config, endpoint, config.bindDN, config.bindPassword);
      return await run(client, endpoint);
    } catch (err) {
      if (err instanceof Problem) throw err;
      if (err instanceof InvalidCredentialsError) throw new Problem(503, "Dizin servis hesabı doğrulanamadı.");
      if (err instanceof Error) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code === "ERR_TLS_CERT_ALTNAME_INVALID") {
          certificateProblem = "LDAP sertifikası sunucu adresiyle eşleşmiyor. Sertifikada yazan DNS adını kullan.";
        } else if (code === "CERT_HAS_EXPIRED" || code === "CERT_NOT_YET_VALID") {
          certificateProblem = "LDAP sertifikasının geçerlilik tarihi doğrulanamadı.";
        } else if (code === "EE_KEY_TOO_SMALL" || code === "CA_KEY_TOO_SMALL" || /certificate key too weak/i.test(err.message)) {
          certificateProblem = "TLS doğrulaması sertifika anahtarını zayıf buldu. LDAP yöneticisinin sertifikayı güncellemesi gerekiyor.";
        } else if (["UNABLE_TO_VERIFY_LEAF_SIGNATURE", "UNABLE_TO_GET_ISSUER_CERT", "UNABLE_TO_GET_ISSUER_CERT_LOCALLY", "SELF_SIGNED_CERT_IN_CHAIN", "DEPTH_ZERO_SELF_SIGNED_CERT"].includes(code ?? "")
          || (code === "UNSPECIFIED" && /certificate.*verif|verif.*certificate/i.test(err.message))) {
          certificateProblem = "LDAP sertifikasının güven zinciri doğrulanamadı. TLS sekmesine kurumun kök ve varsa ara CA sertifikalarını PEM olarak ekle.";
        }
      }
    } finally {
      await client?.unbind().catch(() => undefined);
    }
  }
  if (certificateProblem) throw new Problem(503, certificateProblem);
  throw new Problem(503, "Dizin sunucusuna bağlanılamadı. Adres, bağlantı türü ve arama tabanını kontrol et.");
}

function attributes(config: RuntimeDirectory) {
  return [...new Set([config.userAttribute, "displayName", "cn", "givenName", "sn", "department", "objectGUID", "entryUUID", "userAccountControl", "nsAccountLock"])];
}

async function search(client: Client, config: RuntimeDirectory, clause: string, limit: number) {
  return await client.search(config.searchBase || config.baseDN, {
    scope: "sub", filter: `(&(objectClass=${escapeFilter(config.objectClass)})${clause})`,
    attributes: attributes(config), explicitBufferAttributes: ["objectGUID"], sizeLimit: limit,
    timeLimit: Math.ceil(config.timeoutMs / 1000),
  });
}

async function exact(client: Client, config: RuntimeDirectory, username: string) {
  try {
    const { searchEntries } = await search(client, config, `(${config.userAttribute}=${escapeFilter(username)})`, 2);
    if (searchEntries.length !== 1) return undefined;
    const entry = searchEntries[0];
    const match = candidate(entry, config);
    return match && match.username === username ? { match, dn: entry.dn } : undefined;
  } catch (err) {
    if (err instanceof SizeLimitExceededError) return undefined;
    throw err;
  }
}

export const ldap: Directory = {
  test: config => service(config, async (client, endpoint) => {
    for (const base of new Set([config.baseDN, config.searchBase || config.baseDN])) {
      const result = await client.search(base, { scope: "base", attributes: ["objectClass"], sizeLimit: 1 });
      if (result.searchEntries.length !== 1) throw new Error("Arama tabanı bulunamadı.");
    }
    return endpoint.kind;
  }),
  search: (config, query) => service(config, async client => {
    const escaped = escapeFilter(query);
    try {
      const { searchEntries } = await search(client, config, `(|(${config.userAttribute}=*${escaped}*)(displayName=*${escaped}*)(cn=*${escaped}*))`, 30);
      return searchEntries.flatMap(entry => {
        const match = candidate(entry, config);
        return match ? [match] : [];
      });
    } catch (err) {
      if (err instanceof SizeLimitExceededError) throw new Problem(400, "Çok fazla aday eşleşti. Aramayı daralt.");
      throw err;
    }
  }),
  find: (config, username) => service(config, async client => (await exact(client, config, username))?.match),
  authenticate: (config, username, id, password) => {
    if (!password) return Promise.resolve(false);
    return service(config, async (client, endpoint) => {
      const result = await exact(client, config, username);
      if (!result || result.match.id !== id || result.match.disabled) return false;
      try {
        const userClient = await bind(config, endpoint, result.dn, password);
        await userClient.unbind().catch(() => undefined);
        return true;
      } catch (err) {
        if (err instanceof InvalidCredentialsError) return false;
        throw err;
      }
    });
  },
};
