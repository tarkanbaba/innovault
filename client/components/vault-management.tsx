"use client";

import { useFeedback } from "./notifications";

import { useState, type FormEvent } from "react";
import { api, messageOf, type Session, type Vault } from "../lib/api";
import { WorkspaceLink as Link } from "./workspace-link";
import { AdminTitle, Dialog, PageTabs, usePageQuery } from "./admin-ui";
import { Badge, Empty, Icon } from "./ui";
import { VaultAccess } from "./vault-access";
import { vaultManagementPath } from "./vault-menu";

function VaultGeneral({ vault, onUpdated }: { vault: Vault; onUpdated: (vault: Vault) => void }) {
  const [previous, setPrevious] = useState({ name: vault.name, description: vault.description });
  const [name, setName] = useState(vault.name);
  const [description, setDescription] = useState(vault.description);
  const [busy, setBusy] = useState(false);
  const [, setNotice] = useFeedback<{ text: string; error?: boolean } | undefined>(undefined);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      const saved = await api<Vault>(`/vaults/${vault.id}`, { method: "PATCH", data: { name, description, previous } });
      setPrevious({ name: saved.name, description: saved.description });
      setName(saved.name);
      setDescription(saved.description);
      onUpdated(saved);
      setNotice({ text: "Kasa bilgileri kaydedildi." });
    } catch (error) {
      setNotice({ text: messageOf(error), error: true });
    } finally { setBusy(false); }
  }
  return <form className="card body-card form-card admin-form vault-info-form" onSubmit={save}>
    <fieldset className="admin-fields" disabled={busy}>
      <div><h2>Genel bilgiler</h2><p className="muted">Kasanın adını ve açıklamasını düzenle.</p></div>
      <label>Kasa adı<input required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></label>
      <label>Açıklama<textarea rows={3} maxLength={300} value={description} onChange={event => setDescription(event.target.value)} /></label>
    </fieldset>
    <div className="form-actions"><button className="button primary" disabled={busy || (name === previous.name && description === previous.description)}>{busy ? "Kaydediliyor…" : "Değişiklikleri kaydet"}</button></div>
  </form>;
}

function VaultOperations({ vault, onDeleted }: { vault: Vault; onDeleted: (id: string) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [, setProblem] = useFeedback<string>("");
  async function remove(event: FormEvent) {
    event.preventDefault();
    if (confirmation !== vault.name || busy) return;
    setBusy(true);
    setProblem("");
    try {
      await api(`/vaults/${vault.id}`, { method: "DELETE" });
      onDeleted(vault.id);
    } catch (error) { setProblem(messageOf(error)); }
    finally { setBusy(false); }
  }
  return <>
    <div className="card body-card vault-danger-zone">
      <span className="tile"><Icon name="trash" size={21} /></span>
      <div><h2>Kasayı kalıcı olarak sil</h2><p className="muted">Kasa, içindeki tüm kayıtlar ve kullanıcı erişimleri silinir. Bu işlem geri alınamaz.</p></div>
      <button className="button outline danger" onClick={() => { setConfirming(true); setConfirmation(""); setProblem(""); }}><Icon name="trash" size={16} />Kasayı sil</button>
    </div>
    {confirming && <Dialog title="Kasa kalıcı olarak silinsin mi?" onClose={() => { if (!busy) setConfirming(false); }}>
      <form className="form-card" onSubmit={remove}>
        <p><strong>{vault.name}</strong> kasasındaki tüm kayıtlar ve erişim atamaları silinecek. Onaylamak için kasa adını yaz.</p>
        <label>Kasa adı<input required autoComplete="off" placeholder={vault.name} value={confirmation} onChange={event => setConfirmation(event.target.value)} disabled={busy} /></label>
          <div className="form-actions"><button type="button" className="button outline" disabled={busy} onClick={() => setConfirming(false)}>Vazgeç</button>
          <button className="button danger-solid" disabled={busy || confirmation !== vault.name}>{busy ? "Siliniyor…" : "Kalıcı olarak sil"}</button></div>
      </form>
    </Dialog>}
  </>;
}

export function VaultManagement({ vaults, current, selectedId, legacyAccess = false, canCreate, onUpdated, onDeleted }: {
  vaults: Vault[]; current: Session["user"]; selectedId?: string; legacyAccess?: boolean; canCreate: boolean;
  onUpdated: (vault: Vault) => void; onDeleted: (id: string) => void;
}) {
  const { query } = usePageQuery();
  const [search, setSearch] = useState("");
  const superadmin = current.protected && current.role === "ADMIN";
  const managed = vaults.filter(vault => vault.level === "MANAGE");
  const vault = managed.find(vault => vault.id === selectedId);
  const matches = managed.filter(vault => `${vault.name} ${vault.description}`.toLocaleLowerCase("tr-TR").includes(search.trim().toLocaleLowerCase("tr-TR")));
  const requested = legacyAccess ? "erisim" : query.get("sekme");
  const section = requested === "erisim" || (requested === "islemler" && superadmin) ? requested : "genel";
  if (selectedId && !vault) return <section className="screen admin-screen">
    <AdminTitle icon="shield" title="Kasa açılamadı" description="Kasa bulunamadı veya bu kasayı yönetme yetkin yok." />
    <Link className="button outline" href="/yonetim/kasalar">Kasa yönetimine dön</Link>
  </section>;
  if (!vault) return <section className="screen admin-screen">
    <AdminTitle icon="settings" title="Kasa yönetimi" description={superadmin ? "Tüm kasaların bilgilerini ve kullanıcı erişimlerini yönet." : "Yönetim yetkin bulunan kasaların bilgilerini ve erişimlerini yönet."}
      action={canCreate && <Link className="button primary" href="/yonetim/kasalar/yeni"><Icon name="plus" size={16} />Kasa oluştur</Link>} />
    <div className="collection-toolbar"><label className="search-field"><Icon name="search" /><input type="search" aria-label="Yönetilecek kasa ara" placeholder="Kasa adı veya açıklama ara…" value={search} onChange={event => setSearch(event.target.value)} /></label><span className="collection-count">{matches.length} kasa</span></div>
    {matches.length ? <div className="card admin-table-card"><div className="table-scroll"><table className="admin-table vault-management-table">
      <thead><tr><th scope="col">Kasa</th><th scope="col">Yetkin</th><th scope="col">İşlem</th></tr></thead>
      <tbody>{matches.map(item => <tr key={item.id}>
        <td><div className="vault-table-name"><span className="tile"><Icon name={item.icon} size={20} /></span><div><strong>{item.name}</strong><small>{item.description || "Açıklama eklenmemiş."}</small></div></div></td>
        <td><Badge>{superadmin ? "Süperadmin" : "Kasa yönetimi"}</Badge></td>
        <td><div className="vault-table-actions"><Link className="button outline" href={vaultManagementPath(item.id)}>Yönet<Icon name="chevron" size={15} /></Link></div></td>
      </tr>)}</tbody>
    </table></div></div> : <Empty icon="shield" title={managed.length ? "Kasa bulunamadı" : "Yönetebildiğin kasa yok"}>{managed.length ? "Arama kelimesini değiştir." : canCreate ? "Yeni bir kasa oluşturabilir veya mevcut bir kasa için yönetim yetkisi alabilirsin." : "Yönetim erişimi atanan kasalar burada görünür."}</Empty>}
  </section>;
  const sections = [{ key: "genel", name: "Genel bilgiler" }, { key: "erisim", name: "Kullanıcılar ve yetkiler" }, ...(superadmin ? [{ key: "islemler", name: "Kasa işlemleri" }] : [])];
  return <section className="screen admin-screen">
    <Link className="vault-management-back" href="/yonetim/kasalar"><Icon name="back" size={16} />Kasa yönetimine dön</Link>
    <AdminTitle icon={vault.icon} title={vault.name} description="Kasa bilgilerini ve kullanıcı erişimlerini yönet."
      action={<Link className="button outline" href={`/kasalar/${vault.id}`}><Icon name="grid" size={16} />Kayıtları aç</Link>} />
    <PageTabs label="Kasa yönetimi bölümleri" tabs={sections.map(tab => ({ name: tab.name, href: vaultManagementPath(vault.id, tab.key), active: section === tab.key }))} />
    {section === "erisim" ? <VaultAccess key={vault.id} vault={vault} currentId={current.id} embedded />
      : section === "islemler" && superadmin ? <VaultOperations key={vault.id} vault={vault} onDeleted={onDeleted} />
        : <VaultGeneral key={vault.id} vault={vault} onUpdated={onUpdated} />}
  </section>;
}
