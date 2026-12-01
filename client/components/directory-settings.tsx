"use client";

import { notify, useFeedback } from "./notifications";

import { useEffect, useId, useRef, useState, type FormEvent, type InputHTMLAttributes } from "react";
import Link from "next/link";
import { api, messageOf, type DirectoryConfig, type Session } from "../lib/api";
import { AdminTitle, Dialog, PageTabs, usePageQuery } from "./admin-ui";
import { Badge } from "./ui";

const sections = { sunucu: "Sunucu", kullanicilar: "Kullanıcılar", tls: "Güvenlik (TLS)" } as const;
type Section = keyof typeof sections;
const tab = (value: string | null): Section => {
  if (value === "eslestirme" || value === "kurtarma") return "kullanicilar";
  return value && Object.hasOwn(sections, value) ? value as Section : "sunucu";
};
const transportNames = { ldap: "Şifresiz LDAP", starttls: "StartTLS", ldaps: "LDAPS" } as const;

function editAddresses(config: DirectoryConfig): DirectoryConfig {
  const format = (host: string, scheme?: "ldap" | "ldaps") =>
    host ? `${scheme ?? (config.startTLS ? "ldap" : "ldaps")}://${host.includes(":") ? `[${host}]` : host}` : "";
  return { ...config, host: format(config.host, config.hostScheme), secondaryHost: format(config.secondaryHost, config.secondaryScheme), secondaryPort: config.secondaryHost ? config.secondaryPort : 0 };
}

function DirectoryField({ label, hint, ...input }: { label: string; hint?: string } & InputHTMLAttributes<HTMLInputElement>) {
  const id = useId();
  return <div className="ldap-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} {...input} aria-describedby={hint ? `${id}-hint` : undefined} />
    {hint && <small id={`${id}-hint`} className="muted">{hint}</small>}
  </div>;
}

function RecoveryNameForm({ initial, onChange }: { initial: string; onChange: (username: string) => void }) {
  const [username, setUsername] = useState(initial);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [, setFeedback] = useFeedback<{ text: string; error?: boolean } | undefined>(undefined);
  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setFeedback(undefined);
    try {
      const result = await api<{ username: string }>("/admin/ldap/recovery", { method: "PUT", data: { username, currentPassword: password } });
      onChange(result.username);
      setUsername(result.username);
      setFeedback({ text: "Kurtarma kullanıcı adı güncellendi. Hesabın diğer oturumları kapatıldı." });
    } catch (error) {
      setFeedback({ text: messageOf(error), error: true });
    } finally {
      setPassword("");
      setBusy(false);
    }
  }
  return <form className="card body-card form-card admin-form" onSubmit={save}>
    <h2>Kurtarma kullanıcı adını değiştir</h2>
    <label>Yeni kullanıcı adı<input required autoComplete="off" value={username} onChange={event => setUsername(event.target.value)} /></label>
    <label>Mevcut kurtarma şifresi<input required type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} /></label>
    <div className="form-actions"><button type="submit" className="button primary" disabled={busy || username.trim().toLowerCase() === initial}>Kullanıcı adını değiştir</button></div>
  </form>;
}

export function DirectoryScreen({ user, preview, testOnly, onSaved }: { user: Session["user"]; preview: boolean; testOnly?: boolean; onSaved: (value: DirectoryConfig) => void }) {
  const { query, address } = usePageQuery();
  const selected = tab(query.get("sekme"));
  const [saved, setSaved] = useState<DirectoryConfig>();
  const [draft, setDraft] = useState<DirectoryConfig>();
  const [password, setPassword] = useState("");
  const [notice, setNotice] = useFeedback<{ text: string; error?: boolean } | undefined>(undefined);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const revision = useRef(0);
  useEffect(() => {
    const ctrl = new AbortController();
    api<DirectoryConfig>("/admin/ldap", { signal: ctrl.signal }).then(result => {
      if (!ctrl.signal.aborted) { setSaved(result); setDraft(editAddresses(result)); }
    }).catch(error => { if (!ctrl.signal.aborted) setNotice({ text: messageOf(error), error: true }); });
    return () => ctrl.abort();
  }, []);

  function changed() {
    revision.current += 1;
    setNotice(undefined);
  }
  function update<K extends keyof DirectoryConfig>(key: K, value: DirectoryConfig[K]) {
    setDraft(current => current ? { ...current, [key]: value } : current);
    changed();
  }
  function payload(values: DirectoryConfig) {
    const { bindPasswordPresent: _present, recoveryUsername: _recovery, signedOut: _signedOut, hostScheme: _primary, secondaryScheme: _secondary, ...input } = values;
    return { ...input, bindPassword: password };
  }
  async function testDraft() {
    if (!draft) return;
    const stamp = revision.current;
    setTesting(true);
    try {
      const result = await api<{ endpoint: "primary" | "secondary"; transport: keyof typeof transportNames; preview: boolean }>("/admin/ldap/test", { method: "POST", data: payload(draft) });
      if (stamp === revision.current) notify(`${result.preview ? "Örnek bağlantı" : "Bağlantı"} başarılı. ${result.endpoint === "primary" ? "Birincil" : "İkincil"} sunucu, servis hesabı ve arama tabanı doğrulandı. Bağlantı türü ${transportNames[result.transport]}.`);
    } catch (error) {
      if (stamp === revision.current) notify(messageOf(error), "error");
    } finally {
      setTesting(false);
    }
  }
  async function save() {
    if (!draft) return;
    setConfirm(false);
    setNotice(undefined);
    setSaving(true);
    try {
      const result = await api<DirectoryConfig>("/admin/ldap", { method: "PUT", data: payload(draft) });
      setSaved(result);
      setDraft(editAddresses(result));
      setPassword("");
      setNotice({ text: "LDAP ayarları kaydedildi." });
      onSaved(result);
    } catch (error) {
      setNotice({ text: messageOf(error), error: true });
    } finally {
      setSaving(false);
    }
  }
  function requestSave(event: FormEvent) {
    event.preventDefault();
    if (testOnly) {
      if (!testing) void testDraft();
      return;
    }
    if (saved?.enabled !== draft?.enabled) setConfirm(true);
    else void save();
  }

  const unencrypted = draft && !draft.startTLS && [draft.host, draft.secondaryHost].some(value => /^ldap:\/\//i.test(value.trim()));

  return <section className="screen admin-screen">
    <AdminTitle icon="settings" title={testOnly ? "Gerçek LDAP bağlantı testi" : "LDAP ayarları"} description={testOnly ? "Servis hesabının Bind bilgilerini gir ve bağlantıyı sına. Form değerleri kaydedilmez." : "Dizin bağlantısını, kimlik eşleştirmesini ve kurtarma erişimini yönet."} />
    {preview && <p className="muted admin-explanation">Bu önizleme örnek dizinle çalışıyor. Kurumsal hesabınla test etmek için gerçek LDAP API’sini başlat.</p>}
    {draft ? <form className="card form-card ldap-card" onSubmit={requestSave} noValidate>
      <div className="ldap-tabs-row">
        <PageTabs label="LDAP ayarları sekmeleri" tabs={(Object.entries(sections) as [Section, string][]).map(([key, name]) => ({ name, active: selected === key, href: address({ sekme: key === "sunucu" ? null : key }) }))} />
        <Badge tone={!testOnly && saved?.enabled ? "prod" : "neutral"}>{testOnly ? "Yalnızca test" : saved?.enabled ? "LDAP açık" : "LDAP kapalı"}</Badge>
      </div>
      <fieldset className="admin-fields ldap-fields" disabled={saving}>
        {selected === "sunucu" && <>
          {!testOnly && <label className="check-label"><input type="checkbox" checked={draft.enabled} onChange={event => update("enabled", event.target.checked)} />LDAP ile girişi etkinleştir</label>}
          <div className="ldap-endpoint">
            <DirectoryField label="Sunucu adresi" value={draft.host} placeholder="ldaps://dc01.kurum.example" hint="Şema ve sunucu adı. Tam adresteki port önceliklidir." onChange={event => update("host", event.target.value)} />
            <DirectoryField label="Port" type="number" min={1} max={65535} value={draft.port || ""} hint="LDAPS 636 · LDAP 389 · Global Catalog 3268" onChange={event => update("port", Number(event.target.value))} />
          </div>
          <div className="ldap-endpoint">
            <DirectoryField label="İkincil sunucu adresi (isteğe bağlı)" value={draft.secondaryHost} placeholder="ldaps://dc02.kurum.example" hint="Birincil sunucuya ulaşılamazsa denenir." onChange={event => update("secondaryHost", event.target.value)} />
            <DirectoryField label="İkincil port" type="number" min={1} max={65535} value={draft.secondaryPort || ""} placeholder="636" onChange={event => update("secondaryPort", Number(event.target.value))} />
          </div>
          <div className="form-grid">
            <DirectoryField label="Base DN" value={draft.baseDN} placeholder="DC=kurum,DC=example" hint="Dizin ağacının kökü." onChange={event => update("baseDN", event.target.value)} />
            <DirectoryField label="Arama tabanı" value={draft.searchBase} placeholder="OU=Users,DC=kurum,DC=example" hint="Boş bırakırsan Base DN kullanılır." onChange={event => update("searchBase", event.target.value)} />
          </div>
          <DirectoryField label="Servis hesabı DN (Bind)" value={draft.bindDN} placeholder="CN=svc,OU=Service,DC=kurum,DC=example" hint="Dizini arama yetkisi olan servis hesabı." onChange={event => update("bindDN", event.target.value)} />
          <div className="ldap-endpoint ldap-bind-row">
            <DirectoryField label="Servis hesabı şifresi" type="password" autoComplete="new-password" value={password} placeholder={draft.bindPasswordPresent ? "••••••••" : undefined} hint={testOnly ? "Bağlantı testi için kullanılır." : preview ? "Örnek Bind şifresi Ornek-Bind-2026!" : "AES-256-GCM ile saklanır. Boşsa kayıtlı şifre korunur."} onChange={event => { setPassword(event.target.value); changed(); }} />
            <DirectoryField label="Zaman aşımı (ms)" type="number" min={1000} max={30000} value={draft.timeoutMs || ""} hint="Bağlantı bekleme süresi." onChange={event => update("timeoutMs", Number(event.target.value))} />
          </div>
        </>}
        {selected === "kullanicilar" && <>
          <DirectoryField label="Kullanıcı adı niteliği" value={draft.userAttribute} placeholder="sAMAccountName" onChange={event => update("userAttribute", event.target.value)} />
          <DirectoryField label="Kullanıcı nesne sınıfı" value={draft.objectClass} placeholder="user" onChange={event => update("objectClass", event.target.value)} />
          {!testOnly && <>
            <DirectoryField label="Kurtarma kullanıcı adı" readOnly value={draft.recoveryUsername} hint="Korumalı yerel hesap her iki kimlik modunda giriş yapabilir." />
            {user.protected && <div><Link className="button outline" href="/sifre-degistir">Kurtarma şifresini değiştir</Link></div>}
          </>}
        </>}
        {selected === "tls" && <>
          <label className="check-label"><input type="checkbox" checked={draft.startTLS} onChange={event => update("startTLS", event.target.checked)} />StartTLS kullan</label>
          <p className="muted">Bu seçim ldap:// adresleri için geçerlidir. ldaps:// her zaman TLS kullanır. TLS bağlantılarında sertifika ve sunucu adı doğrulanır.</p>
          <label>CA sertifikası (PEM)<textarea rows={6} value={draft.ca} placeholder="-----BEGIN CERTIFICATE-----" onChange={event => update("ca", event.target.value)} /></label>
        </>}
      </fieldset>
      {(unencrypted || testing) && <div className="ldap-feedback">
        {unencrypted && <p className="ldap-transport-note">StartTLS kapalı. ldap:// üzerinden servis hesabı ve kullanıcı şifreleri ağda şifrelenmeden iletilir.</p>}
        {testing && <p className="muted" role="status">Bağlantı deneniyor…</p>}
      </div>}
      <div className="ldap-actions"><button className={`button ${testOnly ? "primary" : "outline"}`} type="button" disabled={testing || saving} onClick={() => void testDraft()}>Bağlantıyı test et</button>
        {!testOnly && <button className="button primary" disabled={testing || saving} type="submit">Kaydet</button>}</div>
    </form> : !notice && <p role="status" className="muted">LDAP ayarları yükleniyor…</p>}
    {!testOnly && selected === "kullanicilar" && draft && user.protected && <RecoveryNameForm initial={draft.recoveryUsername} onChange={username => {
      setSaved(current => current ? { ...current, recoveryUsername: username } : current);
      setDraft(current => current ? { ...current, recoveryUsername: username } : current);
    }} />}
    {confirm && <Dialog title="Kimlik modu değişsin mi?" onClose={() => setConfirm(false)}><p>{draft?.enabled ? "Normal yerel hesaplar" : "Dizin hesapları"} uyuyan duruma geçecek ve açık oturumları sonlandırılacak. Kasa üyelikleri korunacak.</p>
      <div className="form-actions"><button className="button outline" autoFocus onClick={() => setConfirm(false)}>Vazgeç</button><button className="button primary" onClick={() => void save()}>Modu değiştir</button></div></Dialog>}
  </section>;
}
