"use client";

import { useState, type FormEvent } from "react";
import { downloadExcel, messageOf } from "../lib/api";
import type { Entry } from "../lib/vault";
import { Dialog } from "./admin-ui";
import { Icon, Badge } from "./ui";
import { notify } from "./notifications";
import { matchesSearch } from "./preferences";

export function ExcelExport({ name, vaultId, entries, filteredIds, single, onClose }: {
  name: string; vaultId: string; entries: Entry[]; filteredIds?: string[]; single?: Entry; onClose: () => void;
}) {
  const [scope, setScope] = useState(single ? "single" : "all");
  const [archived, setArchived] = useState(Boolean(single?.archived));
  const [secrets, setSecrets] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const eligible = entries.filter(entry => archived || !entry.archived);
  const ids = single ? [single.id] : scope === "all" ? undefined : scope === "filtered" ? eligible.filter(entry => filteredIds?.includes(entry.id)).map(entry => entry.id) : eligible.filter(entry => selected.includes(entry.id)).map(entry => entry.id);
  const count = ids?.length ?? eligible.length;
  const candidates = eligible.filter(entry => matchesSearch(query, `${entry.title} ${entry.kind} ${entry.environment} ${entry.tags.join(" ")}`));
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !count || count > 1000 || (secrets && !acknowledged)) return;
    setBusy(true); setProblem("");
    try {
      const safeName = name.replace(/[<>:"/\\|?*\x00-\x1f]/g, "-").replace(/\.+$/g, "").slice(0, 80) || "kasa";
      await downloadExcel(vaultId === "personal" ? "/personal/export.xlsx" : `/vaults/${vaultId}/export.xlsx`, { ...(ids && { ids }), includeArchived: archived, includeSecrets: secrets, acknowledgeSecrets: secrets && acknowledged }, `innovault-${safeName}-${new Date().toISOString().slice(0, 10)}.xlsx`);
      notify("Excel dosyası indirildi."); onClose();
    } catch (error) { setProblem(messageOf(error)); notify(messageOf(error), "error"); }
    finally { setBusy(false); }
  }
  return <Dialog className="excel-export-dialog" title={single ? "Kartı Excel’e aktar" : "Kasayı Excel’e aktar"} onClose={() => { if (!busy) onClose(); }}>
    <form className="form-card excel-export-form" onSubmit={submit}>
      <div className="excel-export-summary"><span className="tile"><Icon name="download" size={21} /></span><div><strong>{single?.title ?? name}</strong><span>{single ? name : "Kayıt türleri ayrı Excel sayfalarına yerleştirilir."}</span></div><Badge>{count} kayıt</Badge></div>
      <fieldset className="admin-fields" disabled={busy}>
        {!single && <><label>Aktarım kapsamı<select value={scope} onChange={event => setScope(event.target.value)}>
          <option value="all">Tüm kasa</option>{filteredIds && <option value="filtered">Ekrandaki filtrelenen kayıtlar</option>}<option value="selected">Kayıt seç</option>
        </select></label><label className="check-label"><input type="checkbox" checked={archived} onChange={event => setArchived(event.target.checked)} />Arşivlenmiş kayıtları dahil et</label></>}
        {single?.archived && <p className="muted">Seçili kart arşivlenmiş bir kayıttır.</p>}
        {scope === "selected" && <div className="excel-export-picker">
          <label className="search-field"><Icon name="search" size={16} /><input type="search" aria-label="Aktarım için kayıt ara" placeholder="Kayıt ara…" value={query} onChange={event => setQuery(event.target.value)} /></label>
          <div className="excel-selection-actions"><button type="button" className="button subtle" onClick={() => setSelected(current => [...new Set([...current, ...candidates.map(entry => entry.id)])])}>Görünenleri seç</button><button type="button" className="button subtle" onClick={() => setSelected([])}>Seçimi temizle</button></div>
          <div className="excel-export-choices" role="group" aria-label="Dışa aktarılacak kayıtlar">{candidates.map(entry => <label key={entry.id} className="check-label"><input type="checkbox" checked={selected.includes(entry.id)} onChange={event => setSelected(current => event.target.checked ? [...current, entry.id] : current.filter(id => id !== entry.id))} /><span><strong>{entry.title}</strong><small>{entry.kind}{entry.archived ? " · Arşiv" : ` · ${entry.environment}`}</small></span></label>)}{!candidates.length && <p className="muted">Eşleşen kayıt yok.</p>}</div>
        </div>}
        <div className={`excel-secrets-option ${secrets ? "include-secrets" : ""}`}>
          <label className="check-label"><input type="checkbox" checked={secrets} onChange={event => { setSecrets(event.target.checked); setAcknowledged(false); }} />Gizli alanları dahil et</label>
          {secrets ? <><p>Şifre, özel anahtar, anahtar parolası ve token alanları dosyada okunabilir olacak. Bu Excel dosyası parola ile şifrelenmez.</p><label className="check-label"><input type="checkbox" required checked={acknowledged} onChange={event => setAcknowledged(event.target.checked)} />Gizli bilgileri içeren şifresiz dosyayı indirmeyi onaylıyorum.</label></> : <p>Şifre ve anahtar sütunları eklenmez. Notlar, TNS ve diğer okunabilir bilgiler dosyada yer alır.</p>}
        </div>
        <p className="muted">En fazla 1000 kayıt aktarılabilir. Bu işlem uygulamadaki kayıtları değiştirmez.</p>
        {count > 1000 && <p className="field-error" role="alert">Aktarım sınırı aşıldı. Filtrele veya daha az kayıt seç.</p>}
        {problem && <p className="field-error" role="alert">{problem}</p>}
      </fieldset>
      <div className="form-actions"><button type="button" className="button outline" disabled={busy} onClick={onClose}>Vazgeç</button><button className="button primary" disabled={busy || count === 0 || count > 1000 || (secrets && !acknowledged)}><Icon name={busy ? "loader" : "download"} size={16} />{busy ? "Hazırlanıyor…" : "Excel’i indir"}</button></div>
    </form>
  </Dialog>;
}
