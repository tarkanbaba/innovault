"use client";

import { notify, useFeedback } from "./notifications";

import { useEffect, useState, type FormEvent } from "react";
import { WorkspaceLink as Link } from "./workspace-link";
import { api, messageOf, type Session } from "../lib/api";
import { AdminTitle, Feedback } from "./admin-ui";
import { Icon } from "./ui";

type Manager = { id: string; displayName: string; username: string };

export function VaultCreate({ user }: { user: Session["user"] }) {
  const [managers, setManagers] = useState<Manager[]>();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [managerId, setManagerId] = useState("");
  const [problem, setProblem] = useFeedback<string>("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ name: string; manager?: string }>();

  useEffect(() => {
    const controller = new AbortController();
    api<Manager[]>("/admin/vault-managers", { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setManagers(result);
    }).catch(error => {
      if (!controller.signal.aborted) setProblem(messageOf(error));
    });
    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const manager = managers?.find(candidate => candidate.id === managerId);
    if ((!manager && !user.protected) || saving) return;
    setSaving(true);
    setProblem("");
    try {
      const result = await api<{ name: string }>("/admin/vaults", { method: "POST", data: { name, description, ...(managerId && { managerId }) } });
      setDone({ name: result.name, manager: manager?.displayName });
      notify(`${result.name} kasası oluşturuldu.`);
    } catch (error) {
      setProblem(messageOf(error));
    } finally {
      setSaving(false);
    }
  }

  return <section className="screen admin-screen">
    <AdminTitle icon="lock" title="Kasa oluştur" description="Kasanın adını ve erişimini belirle." />
    {done ? <div className="card body-card form-card">
      <h2>{done.name}</h2>
      {done.manager && <p className="muted">Kasa yöneticisi: {done.manager}</p>}
      <div className="form-actions"><Link className="button outline" href="/">Çalışma alanına dön</Link></div>
    </div> : <form className="card body-card form-card admin-form" onSubmit={submit}>
      <fieldset className="admin-fields" disabled={saving || !managers}>
        <label>Kasa adı<input required maxLength={100} placeholder="Örn. Veritabanları" value={name} onChange={event => setName(event.target.value)} /></label>
        <label>Açıklama<textarea rows={3} maxLength={300} value={description} onChange={event => setDescription(event.target.value)} /></label>
        <label>İlk kasa yöneticisi<span className="select-field"><select required={!user.protected} value={managerId} onChange={event => setManagerId(event.target.value)}>
          <option value="">{user.protected ? "Süperadmin erişimiyle oluştur" : "Kullanıcı seç"}</option>
          {managers?.map(manager => <option key={manager.id} value={manager.id}>{manager.displayName} ({manager.username})</option>)}
        </select><Icon name="down" size={13} /></span></label>
        <p className="muted">{user.protected ? "Korumalı süperadmin her kasaya erişebilir. Kullanıcı yetkilerini kasayı oluşturduktan sonra da atayabilirsin." : "İlk yönetici kasayı açabilir ve diğer kullanıcılara erişim atayabilir."}</p>
      </fieldset>
      {!managers && !problem && <p className="muted" role="status">Etkin hesaplar yükleniyor…</p>}
      {managers?.length === 0 && !user.protected && <Feedback>Atanabilecek başka bir etkin hesap yok. Kurtarma yöneticisiyle kasa oluşturabilir veya Kullanıcılar ekranından bir hesap ekleyebilirsin.</Feedback>}
      <div className="form-actions"><Link className="button outline" href="/">İptal</Link>
        <button type="submit" className="button primary" disabled={saving || !managers || (!managerId && !user.protected)}>{saving ? "Oluşturuluyor…" : "Kasayı oluştur"}</button></div>
    </form>}
  </section>;
}
