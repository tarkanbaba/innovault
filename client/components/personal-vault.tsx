"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, api, messageOf } from "../lib/api";
import { fieldsByKind, type Entry, type Field } from "../lib/vault";
import { generatePassword } from "../lib/password";
import { pushWorkspaceView } from "../lib/navigation";
import { Dialog, PageTabs, usePageQuery } from "./admin-ui";
import { EntryDetails, EntryDialog, EntryList, kindIcons, recordPath } from "./entries";
import { notify } from "./notifications";
import { Empty, Icon, Select } from "./ui";
import { useFormGuard } from "./form-guard";
import { RecordSkeleton } from "./record-skeleton";
import { ExcelExport } from "./excel-export";
import { PersonalExport, PersonalImport } from "./personal-transfer";

function PersonalEditor({ entry, onSaved, onCancel }: { entry: Entry; onSaved: (entry: Entry) => void; onCancel: () => void }) {
  const [kind, setKind] = useState(entry.kind);
  const [title, setTitle] = useState(entry.title);
  const [username, setUsername] = useState(entry.username ?? "");
  const [password, setPassword] = useState("");
  const [url, setUrl] = useState(entry.values?.url ?? "");
  const [notes, setNotes] = useState(entry.values?.notes ?? "");
  const [tags, setTags] = useState(entry.tags.join(", "));
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const dirty = kind !== entry.kind || title !== entry.title || username !== (entry.username ?? "") || Boolean(password) || url !== (entry.values?.url ?? "") || notes !== (entry.values?.notes ?? "") || tags !== entry.tags.join(", ");
  const requestClose = useFormGuard(dirty, busy);
  const isNote = kind === "Güvenli not";
  const passwordPresent = entry.kind === "Hesap / Parola" && entry.fields?.includes("password");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setVisible(false); setErrors({});
    try {
      const saved = await api<Entry>(`/personal/entries${entry.id ? `/${entry.id}` : ""}`, { method: entry.id ? "PATCH" : "POST", data: {
        title, kind, username: isNote ? undefined : username, tags: [...new Set(tags.split(",").map(tag => tag.trim()).filter(Boolean))], version: entry.version,
        secrets: isNote ? { notes } : { password, url, notes }, removed: [...(!url ? ["url"] : []), ...(!notes ? ["notes"] : [])],
      } });
      setPassword(""); onSaved(saved); notify("Kişisel kayıt kaydedildi.");
    } catch (error) { if (error instanceof ApiError) setErrors(error.fields ?? {}); notify(messageOf(error), "error"); }
    finally { setBusy(false); }
  }
  return <section className="detail editor" aria-label="Kişisel kayıt formu">
    <div className="detail-heading"><span className="tile detail-tile"><Icon name={kindIcons[kind]} size={22} /></span><div className="detail-title"><div className="detail-category">Kişisel kasam</div><h2>{entry.id ? "Kaydı düzenle" : "Yeni kayıt"}</h2></div></div>
    <form className="card form-card" onSubmit={submit}><fieldset className="admin-fields" disabled={busy}>
      <div className="form-grid"><label>Kayıt adı<input aria-invalid={Boolean(errors.title)} required maxLength={100} placeholder="Örn. E-posta hesabım" value={title} onChange={event => setTitle(event.target.value)} /></label>
      <Select label="Kayıt türü" value={kind} options={["Hesap / Parola", "Güvenli not"]} onChange={value => setKind(value as Entry["kind"])} /></div>
      {!isNote && <>
        <label>Kullanıcı adı / E-posta (isteğe bağlı)<input autoComplete="off" maxLength={255} value={username} onChange={event => setUsername(event.target.value)} /></label>
        <div className="personal-password"><label htmlFor="personal-password">Şifre</label><div className="personal-password-controls"><input id="personal-password" required={!passwordPresent} type={visible ? "text" : "password"} autoComplete="new-password" maxLength={4096} placeholder={passwordPresent ? "Boş bırakırsan kayıtlı şifre korunur" : "Saklamak istediğin şifre"} value={password} onChange={event => setPassword(event.target.value)} />
          <button type="button" className="icon-button" aria-label={`Şifreyi ${visible ? "gizle" : "göster"}`} onClick={() => setVisible(value => !value)}><Icon name={visible ? "hide" : "eye"} size={17} /></button>
          <button type="button" className="button outline" onClick={() => { setPassword(generatePassword()); setVisible(false); notify("16 karakterli rastgele şifre oluşturuldu."); }}><Icon name="key" size={16} />Şifre oluştur</button></div></div>
        <label>Web adresi (isteğe bağlı)<input autoComplete="off" maxLength={2048} placeholder="https://ornek.com" value={url} onChange={event => setUrl(event.target.value)} /></label>
      </>}
      <label>{isNote ? "Not içeriği" : "Notlar (isteğe bağlı)"}<textarea required={isNote} rows={isNote ? 7 : 2} maxLength={16000} value={notes} onChange={event => setNotes(event.target.value)} /></label>
      <label>Etiketler (isteğe bağlı)<input maxLength={1800} placeholder="Virgülle ayır: e-posta, kişisel" value={tags} onChange={event => setTags(event.target.value)} /></label>
      {Object.keys(errors).length > 0 && <p className="field-error" role="alert">{Object.entries(errors).map(([field, message]) => `${field === "title" ? "Kayıt adı" : field === "url" ? "Web adresi" : field === "notes" ? "Notlar" : field}: ${message}`).join(" ")}</p>}
    </fieldset><div className="form-actions editor-footer"><button type="button" className="button outline" disabled={busy} onClick={() => requestClose(onCancel)}>Vazgeç</button><button className="button primary" disabled={busy}>{busy ? "Kaydediliyor…" : "Kaydet"}</button></div></form>
  </section>;
}

export function PersonalVault({ userId, pathname }: { userId: string; pathname: string }) {
  const { query } = usePageQuery();
  const archived = query.get("durum") === "arsiv";
  const root = `/kisisel-kasam${archived ? "?durum=arsiv" : ""}`;
  const recordId = pathname.split("/")[2] === "kayit" ? pathname.split("/")[3] : undefined;
  const [entries, setEntries] = useState<Entry[]>();
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [detail, setDetail] = useState<Entry>();
  const [detailFailed, setDetailFailed] = useState(false);
  const [editor, setEditor] = useState<Entry>();
  const [confirm, setConfirm] = useState<{ entry: Entry; action: "archive" | "delete" }>();
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [excelEntry, setExcelEntry] = useState<Entry>();
  const [transfer, setTransfer] = useState<"export" | "import">();
  useEffect(() => {
    const ctrl = new AbortController();
    setFailed(false);
    api<Entry[]>("/personal/entries", { signal: ctrl.signal }).then(value => { if (!ctrl.signal.aborted) setEntries(value); })
      .catch(error => { if (!ctrl.signal.aborted) { setFailed(true); notify(messageOf(error), "error"); } });
    return () => ctrl.abort();
  }, [userId, revision]);
  const selectedVersion = entries?.find(item => item.id === recordId)?.version;
  useEffect(() => {
    setDetail(undefined); setDetailFailed(false);
    if (!recordId) return;
    const ctrl = new AbortController();
    api<Entry>(`/personal/entries/${recordId}`, { signal: ctrl.signal }).then(value => { if (!ctrl.signal.aborted) setDetail(value); })
      .catch(error => { if (!ctrl.signal.aborted) { setDetailFailed(true); notify(messageOf(error), "error"); } });
    return () => ctrl.abort();
  }, [recordId, selectedVersion, revision]);
  const read = useCallback(async (field: Field, action: "reveal" | "copy") => (await api<{ value: string }>(`/personal/entries/${recordId}/secrets/${field}/${action}`, { method: "POST" })).value, [recordId]);
  function close() { setEditor(undefined); setDetail(undefined); pushWorkspaceView(root); }
  function saved(entry: Entry) {
    setEditor(undefined); setEntries(current => [entry, ...(current ?? []).filter(item => item.id !== entry.id)]); setDetail(undefined); pushWorkspaceView(recordPath(entry));
  }
  async function mutate(event: FormEvent) {
    event.preventDefault();
    if (!confirm || busy || (confirm.action === "delete" && confirmation !== confirm.entry.title)) return;
    setBusy(true);
    try {
      const { entry, action } = confirm;
      await api(`/personal/entries/${entry.id}${action === "archive" ? "/archive" : ""}`, { method: action === "delete" ? "DELETE" : "PATCH", data: { version: entry.version, ...(action === "archive" && { archived: !entry.archived }) } });
      setConfirm(undefined); close(); setRevision(value => value + 1);
      notify(action === "delete" ? "Kişisel kayıt silindi." : entry.archived ? "Kayıt arşivden çıkarıldı." : "Kişisel kayıt arşivlendi.");
    } catch (error) { notify(messageOf(error), "error"); }
    finally { setBusy(false); }
  }
  if (!entries) return <section className="screen">{failed ? <><Empty icon="lock" title="Kişisel kasa yüklenemedi">Tekrar deneyebilirsin.</Empty><button className="button outline" onClick={() => setRevision(value => value + 1)}>Tekrar dene</button></> : <RecordSkeleton />}</section>;
  return <>
    <EntryList exportConfig={{ vaultId: "personal", name: "Kişisel kasam", entries }} scope={`personal:${archived ? "archive" : "active"}`} personal entries={entries.filter(item => item.archived === archived)} selected={detail} title="Kişisel kasam" description="Sana ait hesaplar, parolalar ve notlar. Bu kayıtlar diğer kullanıcılara paylaşılmaz."
      navigation={<PageTabs label="Kişisel kayıt görünümü" tabs={[{ name: "Kayıtlar", href: "/kisisel-kasam", active: !archived }, { name: "Arşiv", href: "/kisisel-kasam?durum=arsiv", active: archived }]} />}
      action={<><button type="button" className="button outline" onClick={() => setTransfer("import")}><Icon name="upload" size={16} />İçe aktar</button><button type="button" className="button outline" disabled={!entries.length} onClick={() => setTransfer("export")}><Icon name="download" size={16} />Yedek al</button></>}
      onCreate={!archived ? () => setEditor({ id: "", vault: "personal", title: "", kind: "Hesap / Parola", environment: "Kişisel", tags: [], version: 0, updatedAt: "", updatedBy: "" }) : undefined}
      onOpen={entry => { setEditor(undefined); setDetail(undefined); pushWorkspaceView(recordPath(entry)); }} />
    {(editor || recordId) && <EntryDialog title={editor ? "Kişisel kayıt formu" : "Kişisel kayıt bilgileri"} onClose={close}>
      {editor ? <PersonalEditor key={editor.id || "new"} entry={editor} onSaved={saved} onCancel={() => { if (recordId) setEditor(undefined); else close(); }} />
        : detail && detail.id === recordId ? <EntryDetails key={`${detail.id}-${detail.version}`} entry={detail} readableFields={fieldsByKind[detail.kind].filter(field => detail.fields?.includes(field))} read={read} notify={notify}
          onExport={() => setExcelEntry(detail)}
          onEdit={!detail.archived ? () => setEditor(detail) : undefined} onArchive={() => setConfirm({ entry: detail, action: "archive" })} onDelete={() => { setConfirmation(""); setConfirm({ entry: detail, action: "delete" }); }} />
          : <section className="detail">{detailFailed ? <p role="status">Kişisel kayıt açılamadı.</p> : <RecordSkeleton />}</section>}
    </EntryDialog>}
    {confirm && <Dialog title={confirm.action === "delete" ? "Kişisel kayıt silinsin mi?" : confirm.entry.archived ? "Arşivden çıkarılsın mı?" : "Kayıt arşivlensin mi?"} onClose={() => { if (!busy) setConfirm(undefined); }}>
      <form className="form-card" onSubmit={mutate}><p>{confirm.entry.title}{confirm.action === "delete" && " kaydı kalıcı olarak silinecek. Onaylamak için kayıt adını yaz."}</p>
        {confirm.action === "delete" && <label>Kayıt adı<input required autoComplete="off" disabled={busy} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>}
        <div className="form-actions"><button type="button" className="button outline" disabled={busy} onClick={() => setConfirm(undefined)}>Vazgeç</button><button className={`button ${confirm.action === "delete" ? "danger-solid" : "primary"}`} disabled={busy || (confirm.action === "delete" && confirmation !== confirm.entry.title)}>{busy ? "İşleniyor…" : confirm.action === "delete" ? "Kalıcı olarak sil" : "Onayla"}</button></div>
      </form>
    </Dialog>}
    {excelEntry && <ExcelExport single={excelEntry} vaultId="personal" name="Kişisel kasam" entries={entries} onClose={() => setExcelEntry(undefined)} />}
    {transfer === "export" && <PersonalExport entries={entries} onClose={() => setTransfer(undefined)} />}
    {transfer === "import" && <PersonalImport onClose={() => setTransfer(undefined)} onImported={() => setRevision(value => value + 1)} />}
  </>;
}
