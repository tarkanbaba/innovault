"use client";

import { useFeedback } from "./notifications";

import { useEffect, useState } from "react";
import { api, levelNames, messageOf, statusNames, type AccountStatus, type Level, type Vault } from "../lib/api";
import { AdminTitle } from "./admin-ui";
import { Badge, Select } from "./ui";

type Member = { id: string; name: string; username: string; status: AccountStatus; level?: Level; protected: boolean };
export function VaultAccess({ vault, currentId, embedded = false }: { vault: Vault; currentId: string; embedded?: boolean }) {
  const [users, setUsers] = useState<Member[]>();
  const [revision, setRevision] = useState(0);
  const [person, setPerson] = useState("");
  const [level, setLevel] = useState<Level>("READ");
  const [notice, setNotice] = useFeedback<{ text: string; error?: boolean } | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const endpoint = `/vaults/${vault.id}/access`;
  useEffect(() => {
    const ctrl = new AbortController();
    api<Member[]>(endpoint, { signal: ctrl.signal }).then(result => { if (!ctrl.signal.aborted) setUsers(result); }).catch(error => {
      if (!ctrl.signal.aborted) setNotice({ text: messageOf(error), error: true });
    });
    return () => ctrl.abort();
  }, [endpoint, revision]);
  const editable = users?.filter(user => user.id !== currentId && !user.protected) ?? [];
  const assignable = editable.filter(user => !user.level);
  const option = (user: Member) => `${user.name} (${user.username})`;
  async function change(userId: string, level: Level | null) {
    if (busy) return;
    setBusy(true);
    setNotice(undefined);
    try {
      await api(endpoint, { method: "PUT", data: { userId, level } });
      setRevision(value => value + 1);
      setPerson("");
      setNotice({ text: level ? "Kasa erişimi kaydedildi." : "Kasa erişimi kaldırıldı." });
    } catch (error) {
      setNotice({ text: messageOf(error), error: true });
    } finally {
      setBusy(false);
    }
  }
  return <section className={embedded ? "vault-access-panel" : "screen admin-screen"} aria-label="Kasa kullanıcıları ve yetkileri">
    {!embedded && <AdminTitle icon="users" title="Kasa erişimi" description={`${vault.name} kasasına atanmış kullanıcılar.`} />}
    {users ? <>
      <p className="muted vault-access-note">Korumalı süperadmin tüm kasalara otomatik erişir. Kendi erişimini bu ekrandan değiştiremezsin.</p>
      <div className="card body-card"><h2>Mevcut atamalar</h2>
        <p className="muted">Yetki seviyesi değişiklikleri hemen kaydedilir.</p>
        {!users.some(user => user.level) && <p className="muted">Bu kasaya henüz kullanıcı atanmamış. Aşağıdan erişim ekleyebilirsin.</p>}
        <fieldset className="access-members" disabled={busy}><legend className="sr-only">Kasa kullanıcılarının yetkileri</legend>
        {users.filter(user => user.level).map(user => <div className="grant-row" key={user.id}>
          <div><strong>{user.name}{user.id === currentId && " (Sen)"}</strong><small>{user.username} · {statusNames[user.status]}{user.protected && " · Korumalı"}</small></div>
          {!user.protected && user.id !== currentId ? <>
            <Select hideLabel label={`${user.name} erişim seviyesi`} value={levelNames[user.level!]} options={Object.values(levelNames)} onChange={value => {
              const level = (Object.entries(levelNames) as [Level, string][]).find(([, label]) => label === value)?.[0];
              if (level) void change(user.id, level);
            }} />
            <button type="button" className="button outline" onClick={() => void change(user.id, null)} aria-label={`${user.name} erişimini kaldır`}>Kaldır</button>
          </> : <Badge>{levelNames[user.level!]}</Badge>}
        </div>)}
        </fieldset>
      </div>
      <form className="card body-card form-card admin-form" onSubmit={event => { event.preventDefault(); const user = assignable.find(user => option(user) === person); if (user) void change(user.id, level); }}>
        <h2>Erişim ata</h2>
        <fieldset className="admin-fields" disabled={busy || !assignable.length}><div className="form-grid">
          <Select label="Kullanıcı" value={person || "Kullanıcı seç"} options={["Kullanıcı seç", ...assignable.map(option)]} onChange={setPerson} />
          <Select label="Erişim seviyesi" value={levelNames[level]} options={Object.values(levelNames)} onChange={value => {
            setLevel((Object.entries(levelNames) as [Level, string][]).find(([, label]) => label === value)?.[0] ?? "READ");
          }} />
        </div></fieldset>
        {!assignable.length && <p className="muted">Eklenebilecek başka kullanıcı bulunmuyor. Yeni hesaplar Kullanıcılar ekranından eklenir.</p>}
        <div className="form-actions"><button className="button primary" disabled={busy || !assignable.some(user => option(user) === person)}>Atamayı kaydet</button></div>
      </form>
    </> : !notice && <p role="status" className="muted">Kasa yetkileri yükleniyor…</p>}
  </section>;
}
