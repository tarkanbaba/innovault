"use client";

import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { WorkspaceLink as Link } from "./workspace-link";
import { environments, fieldLabels, fieldsByKind, kinds, type Entry, type EntryMutation, type Environment, type Field, type Kind } from "../lib/vault";
import { ApiError, messageOf } from "../lib/api";
import { notify as showNotification, useFeedback, type Notify } from "./notifications";
import { webUrl } from "../lib/web-url";
import { Badge, Empty, Icon, Select } from "./ui";
import { FavoriteButton, matchesSearch, useListPreferences } from "./preferences";
import { FormGuard, useFormGuard, useGuard } from "./form-guard";
import { ExcelExport } from "./excel-export";
import { RecordActionsMenu } from "./record-actions-menu";
import { generatePassword } from "../lib/password";

export const kindIcons = { "Veritabanı": "database", "Web erişimi": "grid", "Sunucu hesabı": "server", "SSH anahtarı": "key", "Uygulama hesabı": "grid", "Güvenli not": "note", "Hesap / Parola": "key" } as const;
export const envTones = { "Üretim": "prod", "Test": "test", "Geliştirme": "dev", "Kişisel": "neutral" } as const;
export const recordPath = (entry: Entry) => entry.vault === "personal" ? `/kisisel-kasam/kayit/${entry.id}${entry.archived ? "?durum=arsiv" : ""}` : entry.archived ? `/arsiv/${entry.vault}/${entry.id}` : `/kasalar/${entry.vault}/kayit/${entry.id}`;
export const dateLabel = (date: string) => new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Istanbul" }).format(new Date(date));

export function EntryList({ entries, selected, title, description, onCreate, onOpen, manageHref, personal = false, action, navigation, scope, vaultNames, embedded = false, exportConfig }: {
  entries: Entry[]; selected?: Entry; title: string; description: string; onCreate?: () => void; onOpen: (entry: Entry) => void; manageHref?: string; personal?: boolean; action?: ReactNode; navigation?: ReactNode;
  scope?: string; vaultNames?: Record<string, string>; embedded?: boolean; exportConfig?: { vaultId: string; name: string; entries: Entry[] };
}) {
  const [exporting, setExporting] = useState(false);
  const [preferences, update] = useListPreferences(scope ?? `${personal ? "personal" : "shared"}:${title}`);
  const { query, environment, kind, view, sort } = preferences;
  const results = entries.filter(entry => matchesSearch(query, [entry.title, entry.username ?? "", entry.kind, entry.environment, vaultNames?.[entry.vault] ?? "", ...entry.tags].join(" "))
    && (environment === "Tüm ortamlar" || environment === entry.environment)
    && (kind === "Tüm türler" || kind === entry.kind))
    .sort((a, b) => sort === "Ada göre" ? a.title.localeCompare(b.title, "tr") : Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  const filtered = Boolean(query.trim() || environment !== "Tüm ortamlar" || kind !== "Tüm türler");
  return <><section className={embedded ? "record-browser embedded-browser" : "screen admin-screen record-browser"} aria-label={title}>
    <div className="list-intro">
      <div className="list-heading"><h1>{title}</h1><div className="record-heading-actions">{action}
        {exportConfig && <button className="button outline" onClick={() => setExporting(true)}><Icon name="download" size={16} />Excel’e aktar</button>}
        {manageHref && <Link className="button outline" href={manageHref}><Icon name="settings" size={16} />Yönet</Link>}
        {onCreate && <button className="button primary" onClick={onCreate}><Icon name="plus" size={16} />Yeni kayıt</button>}
      </div></div><p>{description}</p>{navigation}
      {!embedded && <><label className="search-field"><Icon name="search" /><input type="search" placeholder={personal ? "Kişisel kayıtlarında ara…" : "Bu kasada kayıt, kullanıcı adı veya etiket ara…"} aria-label="Kayıtlarda ara" value={query} onChange={event => update({ query: event.target.value })} /></label>
      <div className="filters record-filter-bar">
        {!personal && <Select hideLabel label="Ortam" value={environment} options={["Tüm ortamlar", ...environments]} onChange={environment => update({ environment })} />}
        <Select hideLabel label="Kayıt türü" value={kind} options={personal ? ["Tüm türler", "Hesap / Parola", "Güvenli not"] : ["Tüm türler", ...kinds, ...(entries.some(entry => entry.kind === "Uygulama hesabı") ? ["Uygulama hesabı"] : [])]} onChange={kind => update({ kind })} />
        <Select hideLabel label="Sıralama" value={sort} options={["Son güncellenen", "Ada göre"]} onChange={sort => update({ sort })} />
        {filtered && <button className="button subtle" onClick={() => update({ query: "", environment: "Tüm ortamlar", kind: "Tüm türler" })}>Filtreleri temizle</button>}
        <div className="view-switch" aria-label="Kayıt görünümü"><button className="icon-button" aria-label="Kart görünümü" aria-pressed={view === "cards"} onClick={() => update({ view: "cards" })}><Icon name="grid" size={17} /></button><button className="icon-button" aria-label="Liste görünümü" aria-pressed={view === "list"} onClick={() => update({ view: "list" })}><Icon name="list" size={18} /></button></div>
      </div></>}
    </div>
    <div className="list-caption" role="status"><span>{filtered ? "Arama sonuçları" : "Kayıtlar"}</span><span>{results.length} kayıt</span></div>
    {results.length ? <ul className={`record-grid ${view === "list" && !embedded ? "record-list-view" : ""}`}>
      {results.map(entry => <li key={entry.id} className="record-card-wrap">
        <Link href={recordPath(entry)} prefetch={false} scroll={false} className="card record-card" aria-current={selected?.id === entry.id ? "page" : undefined} aria-haspopup="dialog" onClick={event => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault(); onOpen(entry);
        }}>
          <span className="record-card-top"><span className={`tile detail-tile ${entry.kind === "Güvenli not" ? "purple" : ""}`}><Icon name={kindIcons[entry.kind]} size={23} /></span>{entry.vault !== "personal" && <Badge tone={envTones[entry.environment]}>{entry.environment}</Badge>}</span>
          <span className="record-card-summary"><strong>{entry.title}</strong><span className="record-card-kind">{entry.kind}{entry.username && ` · ${entry.username}`}</span>
          {vaultNames && <span className="record-vault-name">{entry.vault === "personal" ? "Kişisel kasam" : vaultNames[entry.vault]}</span>}
          {entry.tags.length > 0 && <span className="record-card-tags">{entry.tags.slice(0, 3).map(tag => <span key={tag}>{tag}</span>)}{entry.tags.length > 3 && <span>+{entry.tags.length - 3}</span>}</span>}</span>
          <span className="record-card-open">Görüntüle<Icon name="chevron" size={15} /></span>
        </Link><FavoriteButton entry={entry} />
      </li>)}
    </ul> : <Empty icon={entries.length ? "search" : "note"} title={entries.length ? "Eşleşen kayıt yok" : personal ? "Henüz kişisel kayıt yok" : "Bu kasada henüz kayıt yok"}>{entries.length ? "Arama kelimelerini veya filtreleri değiştir." : onCreate ? "Yeni kayıt düğmesiyle ilk kaydını ekleyebilirsin." : "Kayıtlar eklendiğinde burada görünecek."}</Empty>}
  </section>{exporting && exportConfig && <ExcelExport name={exportConfig.name} vaultId={exportConfig.vaultId} entries={exportConfig.entries} filteredIds={results.map(entry => entry.id)} onClose={() => setExporting(false)} />}</>;
}

export function EntryDialog(props: { title: string; children: ReactNode; onClose: () => void }) {
  return <FormGuard><RecordDialog {...props} /></FormGuard>;
}
function RecordDialog({ title, children, onClose }: { title: string; children: ReactNode; onClose: () => void }) {
  const { request } = useGuard();
  const close = () => request(onClose);
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = element.current;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    dialog?.showModal();
    return () => {
      dialog?.close();
      document.body.style.overflow = overflow;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);
  return <dialog ref={element} className="card native-dialog record-dialog" aria-label={title}
    onCancel={event => { event.preventDefault(); close(); }}
    onClick={event => {
      if (event.target !== event.currentTarget) return;
      const bounds = event.currentTarget.getBoundingClientRect();
      if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
    }}>
    <div className="record-dialog-toolbar"><span>Kayıt bilgileri</span><button autoFocus type="button" className="icon-button" aria-label="Kayıt penceresini kapat" title="Kapat" onClick={close}><Icon name="close" /></button></div>
    {children}
  </dialog>;
}

async function copyValue(value: string, label: string, notify: Notify) {
  try { await navigator.clipboard.writeText(value); return true; }
  catch { notify("Panoya erişilemedi. Görünen değeri elle kopyalayabilirsin.", "error"); return false; }
}
function CopyButton({ getValue, label, notify }: { getValue: () => Promise<string> | string; label: string; notify: Notify }) {
  const [state, setState] = useState<"idle" | "busy" | "copied">("idle");
  useEffect(() => { if (state !== "copied") return; const timer = window.setTimeout(() => setState("idle"), 2000); return () => window.clearTimeout(timer); }, [state]);
  return <button type="button" className={`icon-button ${state === "copied" ? "copy-confirmed" : ""}`} disabled={state === "busy"} aria-label={state === "copied" ? `${label} kopyalandı` : `${label} kopyala`} title={state === "copied" ? "Kopyalandı" : "Kopyala"} onClick={async () => {
    setState("busy"); try { setState(await copyValue(await getValue(), label, notify) ? "copied" : "idle"); } catch (error) { notify(messageOf(error), "error"); setState("idle"); }
  }}><Icon name={state === "busy" ? "loader" : state === "copied" ? "check" : "copy"} size={17} /><span className="sr-only" role="status">{state === "copied" ? "Kopyalandı" : ""}</span></button>;
}
type ReadSecret = (field: Field, action: "reveal" | "copy") => Promise<string>;
function SecretRow({ field, initialValue, read, notify }: { field: Field; initialValue?: string; read: ReadSecret; notify: Notify }) {
  const masked = ["password", "passphrase", "privateKey", "token"].includes(field);
  const [value, setValue] = useState<string | undefined>(masked ? undefined : initialValue);
  const [busy, setBusy] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    if (masked) return;
    if (initialValue !== undefined) { setValue(initialValue); return; }
    let active = true; setBusy(true);
    read(field, "reveal").then(result => { if (active) setValue(result); }).catch(error => { if (active) { setProblem(messageOf(error)); notify(messageOf(error), "error"); } }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [field, read, masked, initialValue, notify]);
  useEffect(() => {
    if (!masked || value === undefined) return;
    const timer = window.setTimeout(() => { setValue(undefined); setExpanded(false); }, 30_000);
    return () => window.clearTimeout(timer);
  }, [value, masked]);
  async function reveal() {
    if (masked && value !== undefined) { setValue(undefined); setExpanded(false); return; }
    setBusy(true); setProblem("");
    try { setValue(await read(field, "reveal")); } catch (error) { setProblem(messageOf(error)); notify(messageOf(error), "error"); } finally { setBusy(false); }
  }
  const long = Boolean(value && (value.length > 240 || value.split("\n").length > 5));
  return <div className="secret-row">
    <div className="secret-content"><span>{fieldLabels[field]}</span><div className={`${masked && value === undefined ? "masked" : "secret-value"} ${long && !expanded ? "value-collapsed" : ""}`}>{value ?? (masked ? "••••••••••••" : busy ? "Yükleniyor…" : "Değer okunamadı.")}</div>
      {long && <button type="button" className="value-expand" aria-expanded={expanded} onClick={() => setExpanded(current => !current)}>{expanded ? "Daralt" : "Tamamını göster"}<Icon name="down" size={13} /></button>}
    </div><div className="secret-actions">
      {(masked || problem) && <button type="button" className="icon-button" disabled={busy} onClick={() => void reveal()} aria-label={`${fieldLabels[field]} ${value !== undefined ? "gizle" : "göster"}`} title={value !== undefined ? "Gizle" : "Göster"}><Icon name={busy ? "loader" : value !== undefined ? "hide" : "eye"} size={17} /></button>}
      <CopyButton label={fieldLabels[field]} getValue={() => read(field, "copy")} notify={notify} />
    </div>
  </div>;
}
export function EntryDetails({ entry, readableFields, read, notify, onEdit, onDuplicate, onArchive, onDelete, onExport }: {
  entry: Entry; readableFields: Field[]; read: ReadSecret; notify: Notify; onEdit?: () => void; onDuplicate?: () => void; onArchive?: () => void; onDelete?: () => void; onExport?: () => void;
}) {
  const credentials: Field[] = ["password", "privateKey", "passphrase", "token"];
  const extras: Field[] = ["notes", "tns", "publicKey", "fingerprint"];
  const groups = [
    { title: "Hesap bilgileri", icon: "lock" as const, username: Boolean(entry.username), fields: readableFields.filter(field => credentials.includes(field)) },
    { title: "Bağlantı bilgileri", icon: "server" as const, username: false, fields: readableFields.filter(field => !credentials.includes(field) && !extras.includes(field)) },
    { title: entry.kind === "Güvenli not" ? "Güvenli not" : "Ek bilgiler", icon: "note" as const, username: false, fields: readableFields.filter(field => extras.includes(field)) },
  ];
  return <section className="detail" aria-label="Kayıt ayrıntısı">
    <div className="detail-heading"><span className="tile detail-tile"><Icon name={kindIcons[entry.kind]} size={25} /></span><div className="detail-title"><div className="detail-category">{entry.kind}</div><h2>{entry.title}</h2></div>
      <div className="detail-heading-actions"><FavoriteButton entry={entry} />{onEdit && <button className="button outline edit-button" onClick={onEdit}><Icon name="edit" size={16} />Düzenle</button>}<RecordActionsMenu onDuplicate={onDuplicate} onExport={onExport} /></div>
    </div><div className="detail-tags">{entry.vault !== "personal" && <Badge tone={envTones[entry.environment]}>{entry.environment}</Badge>}{entry.tags.map(tag => <Badge key={tag}>{tag}</Badge>)}{entry.archived && <Badge>Arşivlendi</Badge>}</div>
    {groups.filter(group => group.username || group.fields.length).map(group => <div className="card detail-card" key={group.title}><div className="card-heading"><Icon name={group.icon} size={17} /><h3>{group.title}</h3></div>
      {group.username && <div className="secret-row"><div className="secret-content"><span>Kullanıcı adı</span><div className="secret-value">{entry.username}</div></div><CopyButton label="Kullanıcı adı" getValue={() => entry.username!} notify={notify} /></div>}
      {group.fields.map(field => <SecretRow key={field} field={field} initialValue={entry.values?.[field]} read={read} notify={notify} />)}</div>)}
    <div className="card meta-card"><span className="tile"><Icon name="clock" size={17} /></span><div><strong>Son güncelleme</strong><p>{entry.updatedBy} · {dateLabel(entry.updatedAt)}</p></div><Badge>Sürüm {entry.version}</Badge></div>
    <div className="record-detail-actions">{onArchive && <button className="button subtle" onClick={onArchive}><Icon name="archive" size={16} />{entry.archived ? "Arşivden çıkar" : "Arşivle"}</button>}{onDelete && <button className="icon-button record-delete" aria-label="Kaydı sil" title="Kaydı sil" onClick={onDelete}><Icon name="trash" size={19} /></button>}</div>
  </section>;
}

export function EntryEditor({ entry, duplicate = false, onSave, onCancel, tagSuggestions = [] }: { entry: Entry; duplicate?: boolean; tagSuggestions?: string[]; onSave: (entry: EntryMutation) => Promise<void>; onCancel: () => void }) {
  const [draft, setDraft] = useState(() => ({
    ...entry,
    title: duplicate ? `${entry.title.slice(0, 92)} (kopya)` : entry.title,
    secrets: Object.fromEntries(Object.entries(entry.values ?? {}).filter(([field]) => !["password", "token", "privateKey", "passphrase"].includes(field))) as EntryMutation["secrets"],
  }));
  const baseline = useRef(JSON.stringify({ title: draft.title, kind: draft.kind, environment: draft.environment, username: draft.username, secrets: draft.secrets, tags: entry.tags.join(", "), removed: [] }));
  const [removed, setRemoved] = useState<Field[]>([]);
  const [tags, setTags] = useState(entry.tags.join(", "));
  const [, setProblem] = useFeedback<string>("");
  const [busy, setBusy] = useState(false);

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [visible, setVisible] = useState<Field[]>([]);
  const id = useId();
  const dirty = JSON.stringify({ title: draft.title, kind: draft.kind, environment: draft.environment, username: draft.username, secrets: draft.secrets, tags, removed }) !== baseline.current;
  const requestClose = useFormGuard(dirty, busy);
  const errorFor = (field: string) => errors[field] ? <small id={`${id}-${field}`} className="field-error" role="alert">{errors[field]}</small> : null;
  const isWeb = draft.kind === "Web erişimi";
  const protocol = draft.secrets.protocol ?? (entry.id && entry.kind === "Web erişimi" ? "" : "https");
  const previewUrl = isWeb ? webUrl(protocol, draft.secrets.host ?? "", draft.secrets.port ?? "", draft.secrets.path ?? "") : "";

  async function submit(event: FormEvent) {
    event.preventDefault();
    const { title, kind, environment, username, version, secrets } = draft;
    const uniqueTags = [...new Set(tags.split(",").map(tag => tag.trim()).filter(Boolean))];
    if (busy) return;
    setBusy(true);
    setProblem(""); setErrors({});
    try {
      const values = { ...secrets };
      if (isWeb && protocol) values.protocol = protocol;
      await onSave({ title, kind, environment, username: username?.trim(), version, tags: uniqueTags, secrets: values, removed });
    } catch (error) {
      if (error instanceof ApiError) setErrors(error.fields ?? {});
      setProblem(messageOf(error));
    } finally {
      setBusy(false);
    }
  }

  return <section className="detail editor" aria-label="Kayıt formu">
    <div className="detail-heading"><span className="tile detail-tile"><Icon name={duplicate ? "copy" : "edit"} size={22} /></span><div className="detail-title"><div className="detail-category">Kayıt formu</div><h2>{duplicate ? "Kaydı çoğalt" : entry.id ? "Kaydı düzenle" : "Yeni kayıt"}</h2></div></div>
    <form className="card form-card" onSubmit={submit}><fieldset className="admin-fields" disabled={busy}>
      <h3 className="form-section-heading">Genel bilgiler</h3>
      <label>Başlık<input aria-invalid={Boolean(errors.title)} aria-describedby={`${id}-title`} required maxLength={100} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} />{errorFor("title")}</label>
      <div className="form-grid">
        <Select label="Kayıt türü" value={draft.kind} options={entry.kind === "Uygulama hesabı" ? [...kinds, "Uygulama hesabı"] : kinds} onChange={value => setDraft({ ...draft, kind: value as Kind })} />
        <Select label="Ortam" value={draft.environment} options={environments} onChange={value => setDraft({ ...draft, environment: value as Environment })} />
      </div>
      {draft.kind === "Güvenli not" && <p className="muted">Bağlantı hesabı gerektirmeyen operasyon notlarını şifreli olarak saklayabilirsin.</p>}
      {draft.kind === "SSH anahtarı" && <p className="muted">Sunucu adresi, kullanıcı adı ve özel anahtar gerekli. Varsayılan SSH portu 22. Anahtar parolası, açık anahtar ve parmak izi isteğe bağlı.</p>}
      {draft.kind === "Sunucu hesabı" && <p className="muted">MobaXterm gibi araçlarda şifreyle bağlandığın sunucunun erişim bilgilerini sakla. Sunucu, kullanıcı adı ve şifre gerekli. Port boşsa SSH için 22 kullanılır.</p>}
      <h3 className="form-section-heading">{draft.kind === "Güvenli not" ? "Not içeriği" : "Hesap ve bağlantı"}</h3>
      {draft.kind !== "Güvenli not" && <label>Kullanıcı adı<input aria-invalid={Boolean(errors.username)} aria-describedby={`${id}-username`} required autoComplete="off" value={draft.username ?? ""} onChange={event => setDraft({ ...draft, username: event.target.value })} />{errorFor("username")}</label>}
      {duplicate ? <p className="muted">Aynı kasada ayrı bir kayıt oluşturulur. Gizli alanları boş bırakırsan kaynak kayıttaki değerler kullanılır.</p> : entry.id && <p className="muted">Gizli alanı boş bırakırsan mevcut değer korunur.</p>}
      {isWeb && <Select label="Protokol" value={protocol || "Kayıtlı protokolü koru"}
        options={entry.id && entry.kind === "Web erişimi" ? ["Kayıtlı protokolü koru", "http", "https"] : ["http", "https"]}
        onChange={value => setDraft({ ...draft, secrets: { ...draft.secrets, protocol: value === "Kayıtlı protokolü koru" ? undefined : value } })} />}
      {(() => {
        const optional: Field[] = draft.kind === "Veritabanı" ? ["notes"] : ["tns", "notes", "publicKey", "fingerprint"];
        const allFields = fieldsByKind[draft.kind].filter(field => !isWeb || (field !== "url" && field !== "protocol"));
        const fields = [...allFields.filter(field => ["password", "privateKey", "passphrase", "token"].includes(field)), ...allFields.filter(field => !["password", "privateKey", "passphrase", "token"].includes(field))];
        const renderField = (field: Field) => {
        const value = draft.secrets[field] ?? "";
        const hadValue = Boolean(entry.fields?.includes(field));
        const marked = removed.includes(field);
        const change = (next: string) => setDraft({ ...draft, secrets: { ...draft.secrets, [field]: next } });
        const hidden = ["password", "token", "passphrase", "privateKey"].includes(field);
        const multiline = ["notes", "tns", "publicKey"].includes(field) || (field === "privateKey" && visible.includes(field));
        const placeholder = hadValue ? "Değer kayıtlı" : isWeb && field === "host" ? "portal.kurum.example veya 10.0.0.10"
          : isWeb && field === "path" ? "/uygulama/login" : ["SSH anahtarı", "Sunucu hesabı"].includes(draft.kind) && field === "port" ? "22"
          : field === "privateKey" ? "-----BEGIN OPENSSH PRIVATE KEY-----" : undefined;
        return <div key={field} className="edit-field"><label>{fieldLabels[field]}{multiline
          ? <textarea aria-invalid={Boolean(errors[field])} aria-describedby={`${id}-${field}`} disabled={marked} placeholder={placeholder} rows={field === "privateKey" ? 7 : field === "tns" ? 4 : 3} spellCheck={false} autoComplete="off" value={value} onChange={event => change(event.target.value)} />
          : <input aria-invalid={Boolean(errors[field])} aria-describedby={`${id}-${field}`} disabled={marked} placeholder={placeholder} type={hidden && !visible.includes(field) ? "password" : "text"} autoComplete="off" onPaste={field === "privateKey" ? event => { event.preventDefault(); change(event.clipboardData.getData("text/plain")); } : undefined} inputMode={field === "port" ? "numeric" : undefined} value={value} onChange={event => change(event.target.value)} />}</label>{errorFor(field)}
          {hidden && <div className="field-tools"><button type="button" className="button subtle" onClick={() => setVisible(current => current.includes(field) ? current.filter(value => value !== field) : [...current, field])}><Icon name={visible.includes(field) ? "hide" : "eye"} size={16} />{field === "privateKey" ? visible.includes(field) ? "Anahtarı gizle" : "Anahtar girişi / görüntüle" : visible.includes(field) ? "Gizle" : "Göster"}</button>{field === "password" && <button type="button" className="button subtle" onClick={() => { change(generatePassword()); setVisible(current => current.filter(value => value !== field)); }}><Icon name="key" size={16} />Şifre oluştur</button>}</div>}
          {isWeb && field === "host" && <small className="muted">Protokolü yukarıdan seç. Portu ayrı alana gir.</small>}
          {hadValue && <label className="check-label"><input type="checkbox" checked={marked} onChange={() => setRemoved(current => marked ? current.filter(name => name !== field) : [...current, field])} />Mevcut değeri kaldır</label>}</div>;
        };
        const primary = fields.filter(field => !optional.includes(field) || draft.kind === "Güvenli not");
        const additional = fields.filter(field => optional.includes(field) && draft.kind !== "Güvenli not");
        return <>{primary.map(field => field === "tns" ? <details key={field} className="optional-fields" open={Boolean(entry.values?.tns) || Boolean(errors.tns) || undefined}><summary>TNS ile bağlantı <span>Sunucu, port ve servis yerine TNS bilgisi de kullanabilirsin.</span></summary><div>{renderField(field)}</div></details> : renderField(field))}{additional.length > 0 && <details className="optional-fields" open={additional.some(field => Boolean(entry.values?.[field]) || Boolean(errors[field])) || undefined}><summary>Ek bilgiler <span>TNS, notlar ve isteğe bağlı alanlar</span></summary><div>{additional.map(renderField)}</div></details>}</>;
      })()}
      {isWeb && <div className="url-preview">
        <label>Oluşturulan URL<input readOnly value={previewUrl} placeholder={entry.id ? "Değişiklikler kayıtlı bağlantıyla kaydederken birleştirilir" : "Adres girildiğinde otomatik oluşur"} /></label>
        <button type="button" className="button outline" disabled={!previewUrl} onClick={() => void copyValue(previewUrl, "URL", showNotification)}>URL’yi kopyala</button>
      </div>}
      <div className="edit-field">
        <label>Etiketler<input value={tags} placeholder="Örn. oracle, finans" aria-describedby="tags-help" onChange={event => setTags(event.target.value)} /></label>
        <small id="tags-help" className="muted">Aramada kullanmak istediğin kelimeleri virgülle ayır.</small>
      </div>
      {tagSuggestions.filter(tag => !tags.split(",").map(value => value.trim()).includes(tag)).length > 0 && <div className="tag-suggestions" aria-label="Etiket önerileri">{tagSuggestions.filter(tag => !tags.split(",").map(value => value.trim()).includes(tag)).slice(0, 8).map(tag => <button key={tag} type="button" onClick={() => setTags(current => `${current.trim()}${current.trim() ? ", " : ""}${tag}`)}><Icon name="plus" size={12} />{tag}</button>)}</div>}
      </fieldset><div className="form-actions editor-footer"><button type="button" className="button outline" onClick={() => requestClose(onCancel)} disabled={busy}>İptal</button><button className="button primary" type="submit" disabled={busy}>{duplicate ? "Yeni kaydı oluştur" : "Kaydet"}</button></div>
    </form>
  </section>;
}
