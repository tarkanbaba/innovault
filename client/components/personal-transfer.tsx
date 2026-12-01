"use client";

import { useState, type FormEvent } from "react";
import { api, messageOf } from "../lib/api";
import type { Entry } from "../lib/vault";
import { backupCsv, decryptBackup, encryptBackup, isEncrypted, maxFileBytes, parseBackupCsv, validateBackup, type PersonalBackup } from "../lib/personal-backup";
import { Dialog } from "./admin-ui";
import { notify } from "./notifications";

function download(text: string, extension: string, type: string) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `innovault-kisisel-${new Date().toISOString().slice(0, 10)}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function PersonalExport({ entries, onClose }: { entries: Entry[]; onClose: () => void }) {
  const [format, setFormat] = useState("encrypted");
  const [scope, setScope] = useState("all");
  const [selected, setSelected] = useState<string[]>([]);
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (format === "encrypted" && (password.length < 12 || password !== confirmation)) return notify("Yedek parolası en az 12 karakter olmalı ve iki alanda eşleşmeli.", "error");
    if (format !== "encrypted" && !accepted) return;
    setBusy(true);
    try {
      const backup = validateBackup(await api<PersonalBackup>("/personal/export", { method: "POST", data: scope === "all" ? {} : { ids: selected } }));
      if (format === "encrypted") download(await encryptBackup(backup, password), "innovault", "application/json");
      else if (format === "json") download(JSON.stringify(backup, null, 2), "json", "application/json");
      else download(backupCsv(backup), "csv", "text/csv;charset=utf-8");
      notify(`${backup.entries.length} kişisel kayıt dışa aktarıldı.`);
      onClose();
    } catch (error) { notify(messageOf(error), "error"); }
    finally { setBusy(false); }
  }
  return <Dialog title="Kişisel kasayı dışa aktar" onClose={() => { if (!busy) onClose(); }}>
    <form className="form-card personal-transfer" onSubmit={submit}>
      <p className="muted">Yalnızca kendi kişisel kayıtların indirilir. Tüm kayıtlar seçimi arşivi de içerir.</p>
      <fieldset className="admin-fields" disabled={busy}>
        <label>Dosya biçimi<select value={format} onChange={event => { setFormat(event.target.value); setAccepted(false); }}>
          <option value="encrypted">Şifreli yedek — önerilen</option><option value="json">JSON — şifresiz</option><option value="csv">CSV / Excel — şifresiz</option>
        </select></label>
        <label>Kayıt kapsamı<select value={scope} onChange={event => setScope(event.target.value)}><option value="all">Tüm kişisel kayıtlar ({entries.length})</option><option value="selected">Kayıt seç</option></select></label>
        {scope === "selected" && <div className="personal-export-selection" role="group" aria-label="Dışa aktarılacak kayıtlar">
          {entries.map(entry => <label className="check-label" key={entry.id}><input type="checkbox" checked={selected.includes(entry.id)} onChange={event => setSelected(current => event.target.checked ? [...current, entry.id] : current.filter(id => id !== entry.id))} /><span>{entry.title}{entry.archived && " (Arşiv)"}</span></label>)}
        </div>}
        {format === "encrypted" ? <>
          <label>Yedek parolası<input required type="password" autoComplete="new-password" minLength={12} maxLength={512} value={password} onChange={event => setPassword(event.target.value)} /></label>
          <label>Yedek parolası tekrar<input required type="password" autoComplete="new-password" minLength={12} maxLength={512} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>
          <p className="muted">Yedeği açarken bu parola gerekir. Uygulamaya gönderilmez ve saklanmaz; unutulursa yedek açılamaz.</p>
        </> : <div className="personal-plaintext-notice"><p>Bu dosyada şifrelerin açık metin olarak bulunur. Dosyaya ulaşan kişi içerikleri okuyabilir.</p><label className="check-label"><input required type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />Şifreleri içeren şifresiz dosyayı indirmeyi onaylıyorum.</label></div>}
      </fieldset>
      <div className="form-actions"><button type="button" className="button outline" disabled={busy} onClick={onClose}>Vazgeç</button><button className="button primary" disabled={busy || !entries.length || (scope === "selected" && !selected.length) || (format !== "encrypted" && !accepted)}>{busy ? "Yedek hazırlanıyor…" : "Dosyayı indir"}</button></div>
    </form>
  </Dialog>;
}

export function PersonalImport({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const [encrypted, setEncrypted] = useState<unknown>();
  const [preview, setPreview] = useState<PersonalBackup>();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [accepted, setAccepted] = useState(false);
  async function choose(file?: File) {
    setEncrypted(undefined); setPreview(undefined); setPassword(""); setAccepted(false);
    if (!file) return;
    if (file.size > maxFileBytes) return notify("Dosya en fazla 10 MB olabilir.", "error");
    setBusy(true);
    try {
      const text = await file.text();
      if (file.name.toLowerCase().endsWith(".csv")) setPreview(parseBackupCsv(text));
      else {
        const value: unknown = JSON.parse(text);
        if (isEncrypted(value)) setEncrypted(value);
        else setPreview(validateBackup(value));
      }
    } catch { notify("Dosya okunamadı. Geçerli bir InnoVault kişisel kasa yedeği seç.", "error"); }
    finally { setBusy(false); }
  }
  async function unlock() {
    setBusy(true);
    try { setPreview(await decryptBackup(encrypted, password)); setPassword(""); setEncrypted(undefined); }
    catch (error) { notify(messageOf(error), "error"); }
    finally { setBusy(false); }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!preview || !accepted || busy) return;
    setBusy(true);
    try {
      const result = await api<{ count: number }>("/personal/import", { method: "POST", data: preview });
      notify(`${result.count} kayıt kişisel kasana eklendi.`);
      onImported(); onClose();
    } catch (error) { notify(messageOf(error), "error"); }
    finally { setBusy(false); }
  }
  return <Dialog title="Kişisel kasaya içe aktar" onClose={() => { if (!busy) onClose(); }}>
    <form className="form-card personal-transfer" onSubmit={submit}>
      <p className="muted">InnoVault şifreli yedeği, JSON veya CSV dosyası seç. En fazla 10 MB ve 1000 kayıt.</p>
      <label>Yedek dosyası<input type="file" accept=".innovault,.json,.csv" disabled={busy} onChange={event => void choose(event.target.files?.[0])} /></label>
      {encrypted !== undefined && <div className="personal-unlock"><label>Yedek parolası<input type="password" autoComplete="off" maxLength={512} disabled={busy} value={password} onChange={event => setPassword(event.target.value)} /></label><button type="button" className="button outline" disabled={busy || !password} onClick={() => void unlock()}>Yedeği aç</button></div>}
      {preview && <div className="personal-import-preview"><strong>{preview.entries.length} kayıt eklenecek</strong><ul>{preview.entries.slice(0, 5).map((item, index) => <li key={index}>{item.title} <span className="muted">· {item.kind}{item.archived ? " · Arşiv" : ""}</span></li>)}</ul>
        {preview.entries.length > 5 && <small className="muted">ve {preview.entries.length - 5} kayıt daha.</small>}
        <p className="muted">Mevcut kayıtlar değiştirilmez. Aynı dosyayı yeniden yüklersen kopya kayıtlar oluşur.</p>
        <label className="check-label"><input type="checkbox" disabled={busy} checked={accepted} onChange={event => setAccepted(event.target.checked)} />Bu kayıtları kişisel kasama ekle.</label>
      </div>}
      <div className="form-actions"><button type="button" className="button outline" disabled={busy} onClick={onClose}>Vazgeç</button><button className="button primary" disabled={busy || !preview || !accepted}>{busy ? "İşleniyor…" : "Kayıtları içe aktar"}</button></div>
    </form>
  </Dialog>;
}
