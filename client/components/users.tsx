"use client";

import { notify, NotificationMessage, useFeedback } from "./notifications";

import { useEffect, useId, useState, type FormEvent } from "react";
import { WorkspaceLink as Link } from "./workspace-link";
import { useRouter } from "next/navigation";
import { api, levelNames, messageOf, roleNames, sourceNames, statusNames, type AccountStatus, type Candidate, type Grant, type Level, type Role, type Session, type User, type UsersData } from "../lib/api";
import { AdminTitle, Dialog, Feedback, PageTabs, usePageQuery } from "./admin-ui";
import { Badge, Empty, Icon, Select } from "./ui";
import { generatePassword } from "../lib/password";

type Assignable = UsersData["assignable"];
const filters = { active: "Aktif", inactive: "Pasif", dormant: "Uyuyan hesaplar", all: "Tümü" } as const;
type Filter = keyof typeof filters;
const matches = (value: string) => value.trim().toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("ı", "i");
const labelToLevel = Object.entries(levelNames) as [Level, string][];
const tone = (status: AccountStatus) => status === "active" ? "prod" : status === "dormant" ? "test" : "neutral";

function AuthorityFields({ role, onRole, grants, setGrants, assignable }: {
  role: Role; onRole: (value: Role) => void; grants: Grant[]; setGrants: (value: Grant[]) => void; assignable: Assignable;
}) {
  return <>
    <Select label="Uygulama rolü" value={roleNames[role]} options={[roleNames.MEMBER, roleNames.ADMIN]} onChange={value => onRole(value === roleNames.ADMIN ? "ADMIN" : "MEMBER")} />
    <div className="authority-fields"><h3>Kasa erişimleri</h3>
      <p className="muted">Uygulama rolü ile kasa yetkisi ayrı atanır. Yalnızca yönettiğin kasalara atama yapabilirsin.</p>
      {assignable.map(vault => <Select key={vault.id} label={vault.name}
        value={levelNames[grants.find(grant => grant.vaultId === vault.id)?.level as Level] ?? "Erişim yok"}
        options={["Erişim yok", ...Object.values(levelNames)]} onChange={value => {
          const level = labelToLevel.find(([, label]) => label === value)?.[0];
          const other = grants.filter(grant => grant.vaultId !== vault.id);
          setGrants(level ? [...other, { vaultId: vault.id, level }] : other);
        }} />)}
      {!assignable.length && <p className="muted">Yönettiğin kasa bulunmuyor.</p>}
    </div>
  </>;
}

function LocalUserForm({ assignable, cancel, done }: { assignable: Assignable; cancel: string; done: (text: string) => void }) {
  const passwordId = useId();
  const [form, setForm] = useState({ firstName: "", lastName: "", username: "", password: "", mustChangePassword: true });
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<Role>("MEMBER");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [pending, setPending] = useState(false);
  const [, setError] = useFeedback<string>("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    setPending(true);
    try {
      await api("/admin/users/local", { method: "POST", data: { ...form, role, grants } });
      done("Yerel kullanıcı oluşturuldu.");
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setPending(false);
    }
  }
  return <form className="card body-card form-card admin-form" onSubmit={submit}>
    <fieldset className="admin-fields" disabled={pending}>
      <h2>Yerel kullanıcı oluştur</h2>
      <div className="form-grid">
        <label>Ad<input required maxLength={100} value={form.firstName} onChange={event => setForm({ ...form, firstName: event.target.value })} /></label>
        <label>Soyad<input required maxLength={100} value={form.lastName} onChange={event => setForm({ ...form, lastName: event.target.value })} /></label>
      </div>
      <label>Kullanıcı adı<input required autoComplete="off" maxLength={128} value={form.username} onChange={event => setForm({ ...form, username: event.target.value })} /></label>
      <div className="password-generator">
        <label htmlFor={passwordId}>Başlangıç şifresi</label>
        <div className="password-generator-row">
          <input id={passwordId} required type={showPassword ? "text" : "password"} minLength={12} maxLength={512} autoComplete="new-password" aria-describedby={`${passwordId}-help`} value={form.password} onChange={event => { setForm({ ...form, password: event.target.value }); }} />
          <button type="button" className="icon-button" disabled={!form.password} aria-label={`Başlangıç şifresini ${showPassword ? "gizle" : "göster"}`} title={showPassword ? "Gizle" : "Göster"} onClick={() => setShowPassword(value => !value)}><Icon name={showPassword ? "hide" : "eye"} size={17} /></button>
          <button type="button" className="icon-button" disabled={!form.password} aria-label="Başlangıç şifresini kopyala" title="Şifreyi kopyala" onClick={async () => {
            try { await navigator.clipboard.writeText(form.password); notify("Şifre kopyalandı."); }
            catch { notify("Panoya erişilemedi. Şifreyi göz simgesiyle açıp elle kopyalayabilirsin.", "error"); }
          }}><Icon name="copy" size={17} /></button>
          <button type="button" className="button outline" onClick={() => {
            const password = generatePassword();
            setForm(current => ({ ...current, password }));
            setShowPassword(false);
            notify("16 karakterli rastgele şifre oluşturuldu.");
          }}><Icon name="key" size={16} />Şifre oluştur</button>
        </div>
        <small id={`${passwordId}-help`} className="muted">En az 12 karakter gerekli. Oluşturulan şifre 16 karakterdir; büyük/küçük harf, rakam ve simge içerir.</small>
      </div>
      <label className="check-label"><input type="checkbox" checked={form.mustChangePassword} onChange={event => setForm({ ...form, mustChangePassword: event.target.checked })} />İlk girişte şifre değiştirilsin</label>
      <AuthorityFields role={role} onRole={setRole} grants={grants} setGrants={setGrants} assignable={assignable} />
    </fieldset>
    <div className="form-actions"><Link className="button outline" href={cancel}>İptal</Link><button className="button primary" disabled={pending}>Kullanıcı oluştur</button></div>
  </form>;
}

const candidateState: Record<NonNullable<Candidate["conflict"]>, string> = {
  active: "Zaten eklenmiş", inactive: "Pasif hesap", dormant: "Uyuyan hesapla çakışıyor", protected: "Korumalı hesapla çakışıyor",
};
function DirectoryWizard({ assignable, cancel, done }: { assignable: Assignable; cancel: string; done: (text: string) => void }) {
  const [step, setStep] = useState(0);
  const [query, setQuery] = useState("");
  const [candidate, setCandidate] = useState<Candidate>();
  const [results, setResults] = useState<{ query: string; items: Candidate[]; error?: string }>();
  const [role, setRole] = useState<Role>("MEMBER");
  const [grants, setGrants] = useState<Grant[]>([]);
  const [, setFeedback] = useFeedback<string>("");
  const [pending, setPending] = useState(false);
  const term = query.trim();

  useEffect(() => {
    if (term.length < 2) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      api<Candidate[]>(`/admin/directory?q=${encodeURIComponent(term)}`, { signal: controller.signal }).then(items => {
        if (!controller.signal.aborted) setResults({ query: term, items });
      }).catch(error => { if (!controller.signal.aborted) setResults({ query: term, items: [], error: messageOf(error) }); });
    }, 280);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [term]);
  const found = term.length >= 2 && results?.query === term ? results : undefined;

  async function add() {
    if (!candidate) return;
    setPending(true);
    setFeedback("");
    try {
      await api("/admin/users/directory", { method: "POST", data: { username: candidate.username, directoryId: candidate.id, role, grants } });
      done("Dizin kullanıcısı eklendi.");
    } catch (error) {
      setFeedback(messageOf(error));
    } finally {
      setPending(false);
    }
  }
  return <div className="card body-card form-card admin-form">
    <h2>Dizinden kullanıcı ekle</h2>
    <ol className="wizard-steps">{["Kullanıcı seç", "Erişimleri belirle", "Onayla"].map((label, index) =>
      <li key={label} aria-current={step === index ? "step" : undefined}><span>{index + 1}</span>{label}</li>)}</ol>
    {step === 0 && <>
      <label>Active Directory’de ara<input type="search" value={query} placeholder="Kullanıcı adı veya görünen ad" onChange={event => setQuery(event.target.value)} /></label>
      {term.length < 2 ? <p className="muted">Aramak için en az iki karakter gir.</p> : !found ? <p role="status" className="muted">Dizinde aranıyor…</p>
        : found.error ? <NotificationMessage error>{found.error}</NotificationMessage>
          : !found.items.length ? <p role="status" className="muted">Dizinde eşleşen kullanıcı bulunamadı.</p>
            : <div className="directory-results">{found.items.map(user => <label key={user.id} className="candidate-row">
              <input type="radio" name="directory-candidate" aria-label={user.name} checked={candidate?.id === user.id} disabled={user.disabled || Boolean(user.conflict)} onChange={() => setCandidate(user)} />
              <span><strong>{user.name}</strong><small>{user.username}{user.department && ` · ${user.department}`}</small></span>
              {user.conflict && <Badge tone="test">{candidateState[user.conflict]}</Badge>}{user.disabled && <Badge>Dizinde devre dışı</Badge>}
            </label>)}</div>}
      {candidate && <p className="muted">Seçili hesap <strong>{candidate.name} ({candidate.username})</strong></p>}
    </>}
    {step === 1 && <AuthorityFields role={role} onRole={setRole} grants={grants} setGrants={setGrants} assignable={assignable} />}
    {step === 2 && candidate && <div className="review-card"><h3>{candidate.name}</h3><p>{candidate.username}{candidate.department && ` · ${candidate.department}`}</p>
      <p><strong>Uygulama rolü</strong> {roleNames[role]}</p>
      <div><strong>Kasa erişimleri</strong>
        {grants.length ? <ul>{grants.map(grant => <li key={grant.vaultId}>{assignable.find(vault => vault.id === grant.vaultId)?.name} · {levelNames[grant.level]}</li>)}</ul> : <p className="muted">Erişim ataması seçilmedi.</p>}</div>
    </div>}
    <div className="form-actions"><Link className="button outline" href={cancel}>İptal</Link>
      {step > 0 && <button className="button outline" disabled={pending} onClick={() => { setStep(step - 1); setFeedback(""); }}>Geri</button>}
      {step < 2 ? <button className="button primary" disabled={!candidate} onClick={() => setStep(step + 1)}>Devam et</button>
        : <button className="button primary" disabled={pending} onClick={() => void add()}>Kullanıcıyı ekle</button>}
    </div>
  </div>;
}

function EditUser({ user, assignable, canReset, canRemove, cancel, done }: {
  user: User; assignable: Assignable; canReset: boolean; canRemove: boolean; cancel: string; done: (text: string) => void;
}) {
  const [active, setActive] = useState(user.active);
  const [name, setName] = useState({ firstName: user.firstName, lastName: user.lastName });
  const [role, setRole] = useState(user.role);
  const [grants, setGrants] = useState<Grant[]>(user.grants.filter(grant => assignable.some(vault => vault.id === grant.vaultId)).map(({ vaultId, level }) => ({ vaultId, level })));
  const [, setFeedback] = useFeedback<string>("");
  const [pending, setPending] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [dialog, setDialog] = useState(false);
  const [temporary, setTemporary] = useState("");
  const [copied, setCopied] = useState(false);
  const reservedGrants = user.grants.filter(grant => !assignable.some(vault => vault.id === grant.vaultId));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setFeedback("");
    try {
      await api(`/admin/users/${user.id}`, { method: "PATCH", data: { version: user.version, active, role, grants, ...(user.source === "LOCAL" && name) } });
      done("Kullanıcı ve kasa erişimleri güncellendi.");
    } catch (error) {
      setFeedback(messageOf(error));
    } finally {
      setPending(false);
    }
  }
  async function reset() {
    setResetting(true);
    setFeedback("");
    const password = Array.from(crypto.getRandomValues(new Uint8Array(18)), byte => byte.toString(16).padStart(2, "0")).join("");
    try {
      await api(`/admin/users/${user.id}/reset-password`, { method: "POST", data: { temporaryPassword: password } });
      setTemporary(password);
    } catch (error) {
      setFeedback(messageOf(error));
      setDialog(false);
    } finally {
      setResetting(false);
    }
  }
  return <>
    <form className="card body-card form-card admin-form" onSubmit={submit}>
      <fieldset className="admin-fields" disabled={pending}>
        <h2>{user.name}</h2>
        <div className="form-grid">
          <label>Kimlik kaynağı<input readOnly value={sourceNames[user.source]} /></label>
          <label>Kullanıcı adı<input readOnly value={user.username} /></label>
          <label>Ad<input required={user.source === "LOCAL"} readOnly={user.source === "LDAP"} value={name.firstName} onChange={event => setName({ ...name, firstName: event.target.value })} /></label>
          <label>Soyad<input required={user.source === "LOCAL"} readOnly={user.source === "LDAP"} value={name.lastName} onChange={event => setName({ ...name, lastName: event.target.value })} /></label>
        </div>
        {user.source === "LDAP" && <p className="muted">Ad, soyad ve kullanıcı adı Active Directory’de yönetilir.{user.department && ` Bölüm: ${user.department}.`}</p>}
        {user.status === "dormant" && <Feedback>Bu hesap geçerli kimlik modunda uyuyor. Aşağıdaki aktiflik seçimi, hesabın kendi modu açıldığında uygulanır.</Feedback>}
        <p className="muted">Pasifleştirmek giriş yapmasını engeller; hesabı ve kişisel kayıtlarını korur.</p>
        <label className="check-label"><input type="checkbox" checked={active} onChange={event => setActive(event.target.checked)} />Hesap aktif</label>
        <AuthorityFields role={role} onRole={setRole} grants={grants} setGrants={setGrants} assignable={assignable} />
        {reservedGrants.length > 0 && <p className="muted">Yönetemediğin mevcut atamalar {reservedGrants.map(grant => `${grant.vaultName} (${levelNames[grant.level]})`).join(", ")}.</p>}
      </fieldset>
        <div className="admin-form-footer">
        {canRemove && <button className="button danger-outline" type="button" disabled={pending} onClick={() => setRemoving(true)}><Icon name="trash" size={16} />Kullanıcıyı kaldır</button>}
        {canReset && <button className="button outline" type="button" disabled={pending} onClick={() => setDialog(true)}>Geçici şifreyle sıfırla</button>}
        <div className="form-actions"><Link className="button outline" href={cancel}>İptal</Link><button className="button primary" disabled={pending}>Değişiklikleri kaydet</button></div>
      </div>
    </form>
    {removing && <UserRemoval user={user} onClose={() => setRemoving(false)} done={done} />}
    {dialog && <Dialog title={temporary ? "Geçici şifre oluşturuldu" : "Kullanıcının şifresi sıfırlansın mı?"} onClose={() => {
      if (resetting) return;
      if (temporary) done("Şifre sıfırlandı ve oturumlar sonlandırıldı.");
      else setDialog(false);
    }}>
      {temporary ? <>
        <p>Bu şifreyi kullanıcıya güvenli bir kanaldan ilet. Kullanıcı ilk girişte şifresini değiştirecek.</p><code className="temporary-code">{temporary}</code>
        <div className="form-actions"><button className="button outline" onClick={async () => { try { await navigator.clipboard.writeText(temporary); setCopied(true); } catch { setCopied(false); } }}>{copied ? "Kopyalandı" : "Kopyala"}</button><button className="button primary" onClick={() => done("Şifre sıfırlandı ve oturumlar sonlandırıldı.")}>Tamam</button></div>
      </> : <>
        <p>{user.name} için geçici şifre oluşturulacak ve mevcut oturumlar kapatılacak.</p>
        <div className="form-actions"><button className="button outline" disabled={resetting} autoFocus onClick={() => setDialog(false)}>Vazgeç</button><button className="button primary" disabled={resetting} onClick={() => void reset()}>Şifreyi sıfırla</button></div>
      </>}
    </Dialog>}
  </>;
}

type Removal = { username: string; version: number; personalEntries: number; sharedEntries: number; sessions: number; canRemove: boolean; grants: { name: string; level: Level }[] };
function UserRemoval({ user, onClose, done }: { user: User; onClose: () => void; done: (text: string) => void }) {
  const [impact, setImpact] = useState<Removal>();
  const [problem, setProblem] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    api<Removal>(`/admin/users/${user.id}/removal`, { signal: controller.signal }).then(value => { if (!controller.signal.aborted) setImpact(value); }).catch(error => { if (!controller.signal.aborted) setProblem(messageOf(error)); });
    return () => controller.abort();
  }, [user.id]);
  async function remove(event: FormEvent) {
    event.preventDefault();
    if (!impact?.canRemove || confirmation !== impact.username || busy) return;
    setBusy(true); setProblem("");
    try {
      await api(`/admin/users/${user.id}`, { method: "DELETE", data: { version: impact.version, username: confirmation } });
      onClose(); done("Kullanıcı kaldırıldı. Ortak kasa kayıtları korundu.");
    } catch (error) { setProblem(messageOf(error)); }
    finally { setBusy(false); }
  }
  return <Dialog className="removal-dialog" title="Kullanıcıyı uygulamadan kaldır" onClose={() => { if (!busy) onClose(); }}>
    <form className="form-card" onSubmit={remove}>
      <p><strong>{user.name}</strong> · {user.username}</p>
      {problem && <p className="field-error" role="alert">{problem}</p>}
      {!impact && !problem ? <p role="status">Silme etkisi kontrol ediliyor…</p> : impact && <>
        <ul className="removal-impact"><li>{impact.sessions} oturum sonlandırılacak.</li><li>{impact.grants.length} kasa erişimi kaldırılacak.</li><li>{impact.sharedEntries} ortak kaydın içeriği korunacak. Son güncelleyen bilgisi işlemi yapan süperadmine bağlanacak; kayıt tarihi ve sürümü değişmeyecek.</li></ul>
        {impact.grants.length > 0 && <div className="detail-tags">{impact.grants.map(grant => <Badge key={grant.name}>{grant.name} · {levelNames[grant.level]}</Badge>)}</div>}
        {impact.canRemove ? <><p className="muted">Bu işlem yalnızca InnoVault hesabını kaldırır. Domain hesabını etkilemez. Kullanıcı daha sonra yeniden eklenebilir.</p><label>Onaylamak için kullanıcı adını yaz<input required autoComplete="off" disabled={busy} placeholder={impact.username} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label></>
          : <p className="field-error" role="alert">Bu kullanıcıya ait {impact.personalEntries} kişisel kayıt var; hesap silinemez. Hesabı pasifleştirebilir veya kullanıcının kendi kayıtlarını dışa aktarıp kaldırmasını bekleyebilirsin.</p>}
      </>}
      <div className="form-actions"><button type="button" autoFocus className="button outline" disabled={busy} onClick={onClose}>Vazgeç</button><button className="button danger-solid" disabled={busy || !impact?.canRemove || confirmation !== impact.username}>{busy ? "Kaldırılıyor…" : "Kullanıcıyı kaldır"}</button></div>
    </form>
  </Dialog>;
}

export function UsersScreen({ current }: { current: Session["user"] }) {
  const router = useRouter();
  const { query, address, replace } = usePageQuery();
  const [state, setState] = useState<UsersData>();
  const [revision, setRevision] = useState(0);
  const [notice, setNotice] = useFeedback<{ text: string; error?: boolean } | undefined>(undefined);
  const status = query.get("durum");
  const filter = status && Object.hasOwn(filters, status) ? status as Filter : "active";
  const search = query.get("ara") ?? "";
  const creating = query.get("islem") === "yeni";
  const selectedId = query.get("kullanici");
  const selected = state?.users.find(user => user.id === selectedId);
  const cancel = address({ islem: null, kullanici: null });

  useEffect(() => {
    const controller = new AbortController();
    api<UsersData>("/admin/users", { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setState(result);
    }).catch(error => { if (!controller.signal.aborted) setNotice({ text: messageOf(error), error: true }); });
    return () => controller.abort();
  }, [revision]);

  function done(text: string) {
    setNotice({ text });
    setRevision(value => value + 1);
    router.replace(cancel, { scroll: false });
  }
  const rows = state?.users.filter(user => (filter === "all" || user.status === filter) &&
    matches(`${user.name} ${user.username} ${user.department ?? ""}`).includes(matches(search)));

  return <section className="screen admin-screen">
    <AdminTitle icon="users" title="Kullanıcılar" description="Yerel hesapları, dizin kullanıcılarını ve kasa erişimlerini yönet."
      action={state && !creating && !selectedId && <Link className="button primary" href={address({ islem: "yeni", kullanici: null })}><Icon name="plus" size={17} />{state.ldapEnabled ? "Dizinden ekle" : "Kullanıcı oluştur"}</Link>} />
    {!state ? !notice && <p role="status" className="muted">Kullanıcılar yükleniyor…</p>
      : creating ? (state.ldapEnabled ? <DirectoryWizard assignable={state.assignable} cancel={cancel} done={done} /> : <LocalUserForm assignable={state.assignable} cancel={cancel} done={done} />)
        : selectedId ? selected && !selected.protected && selected.id !== current.id
          ? <EditUser canRemove={current.protected} key={selected.id} user={selected} assignable={state.assignable} cancel={cancel} done={done}
            canReset={selected.source === "LOCAL" && selected.role === "MEMBER" && selected.grants.every(grant => state.assignable.some(vault => vault.id === grant.vaultId))} />
          : <><Feedback error>Bu kullanıcı düzenlenemiyor.</Feedback><Link className="button outline" href={cancel}>Kullanıcı listesine dön</Link></>
          : <>
            <PageTabs label="Hesap durumu filtreleri" tabs={(Object.entries(filters) as [Filter, string][]).map(([key, name]) => ({
              name, active: filter === key, href: address({ durum: key === "active" ? null : key }),
            }))} />
            {filter === "dormant" && <p className="muted admin-explanation">Uyuyan hesapların kimlik kaynağı geçerli giriş moduyla uyuşmuyor. Kasa atamaları ve hesap geçmişi korunur.</p>}
            <div className="card admin-table-card">
              <div className="table-toolbar"><label className="search-field"><Icon name="search" /><input type="search" aria-label="Kullanıcı ara" placeholder="Ad veya kullanıcı adı ara" value={search} onChange={event => replace({ ara: event.target.value || null })} /></label><span>{rows?.length ?? 0} kullanıcı</span></div>
              {rows?.length ? <div className="table-scroll"><table className="admin-table"><thead><tr><th scope="col">Kullanıcı</th><th scope="col">Kimlik kaynağı</th><th scope="col">Uygulama rolü</th><th scope="col">Hesap durumu</th><th scope="col">Kasa erişimleri</th><th scope="col">İşlem</th></tr></thead>
                <tbody>{rows.map(user => <tr key={user.id}>
                  <td><strong>{user.name}</strong><small>{user.username}</small></td><td>{sourceNames[user.source]}</td><td>{roleNames[user.role]}</td>
                  <td><Badge tone={tone(user.status)}>{statusNames[user.status]}</Badge>{user.status === "dormant" && !user.active && <small>Hesap ayrıca pasif</small>}</td>
                  <td>{user.grants.length ? user.grants.map(grant => <small key={grant.vaultId}>{grant.vaultName} · {levelNames[grant.level]}</small>) : <span className="muted">Atama yok</span>}</td>
                  <td>{user.protected ? <Badge>Korumalı</Badge> : user.id === current.id ? <Badge>Sen</Badge> : <Link className="button outline" aria-label={`${user.name} düzenle`} href={address({ kullanici: user.id })}>Düzenle</Link>}</td>
                </tr>)}</tbody></table></div>
                : <Empty title="Kullanıcı bulunamadı">Aramayı veya durum filtresini değiştir.</Empty>}
            </div>
          </>}
  </section>;
}
