"use client";

import { PreferencesProvider } from "./preferences";
import { ExcelExport } from "./excel-export";
import { RecordSkeleton } from "./record-skeleton";

import { Suspense, useCallback, useEffect, useState } from "react";
import { WorkspaceLink as Link } from "./workspace-link";
import { usePathname, useRouter } from "next/navigation";
import { api, ApiError, levelNames, messageOf, roleNames, setSessionToken, type DirectoryConfig, type Mode, type Session, type Vault } from "../lib/api";
import { fieldsByKind, type Entry, type EntryMutation, type Field } from "../lib/vault";
import { EntryDetails, EntryDialog, EntryEditor, EntryList, recordPath } from "./entries";
import { Login, PasswordScreen } from "./account";
import { DirectoryScreen } from "./directory-settings";
import { UsersScreen } from "./users";
import { VaultManagement } from "./vault-management";
import { vaultManagementPath } from "./vault-menu";
import { VaultCreate } from "./vault-create";
import { VaultHome } from "./vault-home";
import { PersonalVault } from "./personal-vault";
import { notify, useFeedback } from "./notifications";
import { Dialog } from "./admin-ui";
import { Badge, Brand, Empty, Icon, type IconName } from "./ui";
import { ThemeToggle } from "./theme-toggle";
import { pushWorkspaceView } from "../lib/navigation";

const vaultPath = (id: string) => `/kasalar/${id}`;
const entryApi = (entry: Pick<Entry, "vault" | "id">) => `/vaults/${entry.vault}/entries${entry.id ? `/${entry.id}` : ""}`;
const navLabels: Record<string, string> = {
  "/yonetim/ldap": "LDAP ayarları",
  "/yonetim/kullanicilar": "Kullanıcılar",
  "/yonetim/kasalar/yeni": "Kasa oluştur",
  "/yonetim/kasalar": "Kasa yönetimi",

};

export function Workspace() {
  const pathname = usePathname();
  const router = useRouter();
  const [session, setSession] = useState<Session | null>();
  const [mode, setMode] = useState<Mode>();
  const [vaults, setVaults] = useState<Vault[]>();
  const [entries, setEntries] = useState<Entry[]>([]);
  const [detail, setDetail] = useState<Entry>();
  const [problem, setProblem] = useFeedback<string>("");
  const [detailProblem, setDetailProblem] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState<Entry>();
  const [excelEntry, setExcelEntry] = useState<Entry>();
  const [recordReturn, setRecordReturn] = useState<{ id: string; path: string }>();
  const [duplicating, setDuplicating] = useState(false);
  const [confirm, setConfirm] = useState<Entry>();
  const [deleteEntry, setDeleteEntry] = useState<Entry>();
  const [deleteName, setDeleteName] = useState("");
  const [archiving, setArchiving] = useState(false);
  const [menu, setMenu] = useState(false);
  const user = session?.user;
  const userId = user?.id;
  const mustChange = user?.mustChangePassword;
  const collectionPath = pathname.startsWith("/arsiv/") ? "/arsiv" : pathname.replace(/\/kayit\/[^/]+$/, "");

  useEffect(() => {
    const ctrl = new AbortController();
    api<Mode>("/auth/mode", { signal: ctrl.signal }).then(result => {
      if (!ctrl.signal.aborted) setMode(result);
    }).catch(error => { if (!ctrl.signal.aborted) setProblem(messageOf(error)); });
    api<Session>("/auth/session", { signal: ctrl.signal }).then(result => {
      if (!ctrl.signal.aborted) { setSessionToken(result.csrf); setSession(result); }
    }).catch(error => {
      if (ctrl.signal.aborted) return;
      if (!(error instanceof ApiError && error.status === 401)) setProblem(messageOf(error));
      setSession(null);
    });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    const listener = () => {
      setSessionToken();
      setSession(null);
      setVaults(undefined);
      setEntries([]);
      setDetail(undefined);
      setEditor(undefined);
      setDuplicating(false);
      setExcelEntry(undefined);
      setConfirm(undefined);
      setDeleteEntry(undefined);
      setMenu(false);
      setNotice("Oturum sonlandı. Yeniden giriş yap.");
      void api<Mode>("/auth/mode").then(setMode).catch(() => undefined);
      router.replace("/login");
    };
    window.addEventListener("kasa-session-ended", listener);
    return () => window.removeEventListener("kasa-session-ended", listener);
  }, [router]);

  useEffect(() => {
    if (!userId || mustChange) return;
    const ctrl = new AbortController();
    Promise.all([
      api<Vault[]>("/vaults", { signal: ctrl.signal }),
      api<Entry[]>("/entries", { signal: ctrl.signal }),
    ]).then(([allowed, records]) => {
      if (!ctrl.signal.aborted) { setVaults(allowed); setEntries(records); setProblem(""); }
    }).catch(error => { if (!ctrl.signal.aborted) setProblem(messageOf(error)); });
    return () => ctrl.abort();
  }, [userId, mustChange, collectionPath, revision]);

  const visible = vaults ?? [];
  const route = pathname.split("/").filter(Boolean);
  const archived = route[0] === "arsiv";
  const vaultManagementRoute = route[0] === "yonetim" && route[1] === "kasalar" && (route.length === 2 || (route.length === 3 && route[2] !== "yeni"));
  const vaultId = archived ? route[1] : route[0] === "kasalar" ? route[1] : vaultManagementRoute ? route[2] : undefined;
  const activeVault = visible.find(vault => vault.id === vaultId);
  const canManage = activeVault?.level === "MANAGE";
  const canWrite = canManage || activeVault?.level === "WRITE";
  const isAdmin = user?.role === "ADMIN";
  const superadmin = Boolean(user?.protected && isAdmin);
  const hasManagedVault = visible.some(vault => vault.level === "MANAGE");
  const accessRoute = route[0] === "kasalar" && route[2] === "erisim" && route.length === 3;
  const isManagement = Object.hasOwn(navLabels, pathname) || vaultManagementRoute || accessRoute;
  const listRoute = pathname === "/arsiv"
    || (route[0] === "kasalar" && (route.length === 2 || (route[2] === "kayit" && route.length === 4)))
    || (archived && route.length === 3);
  const recordId = archived ? route[2] : route[2] === "kayit" ? route[3] : undefined;
  const list = entries.filter(entry => Boolean(entry.archived) === archived && (pathname === "/arsiv" ? visible.some(vault => vault.id === entry.vault) : entry.vault === activeVault?.id));
  const selected = recordId ? list.find(entry => entry.id === recordId) : undefined;
  const selectedVault = selected?.vault;
  const selectedId = selected?.id;
  const selectedVersion = selected?.version;
  const actualDetail = detail && selectedId === detail.id && selectedVersion === detail.version ? detail : undefined;
  const selectedAccess = visible.find(vault => vault.id === selectedVault)?.level;
  const canChangeSelection = selectedAccess === "WRITE" || selectedAccess === "MANAGE";
  const workspaceMode = Boolean(listRoute && (activeVault || pathname === "/arsiv"));
  const title = pathname.startsWith("/kisisel-kasam") ? "Kişisel kasam" : pathname === "/" ? "Kasalar" : vaultManagementRoute || accessRoute ? activeVault?.name ?? "Kasa yönetimi" : isManagement ? navLabels[pathname] : archived ? "Arşiv" : activeVault?.name ?? "Kasalar";
  const back = recordReturn && recordReturn.id === recordId ? recordReturn.path : archived ? "/arsiv" : activeVault ? vaultPath(activeVault.id) : "/";
  const readField = useCallback(async (field: Field, action: "reveal" | "copy") => {
    if (!actualDetail) throw new Error("Kayıt açılamadı.");
    return (await api<{ value: string }>(`${entryApi(actualDetail)}/secrets/${field}/${action}`, { method: "POST" })).value;
  }, [actualDetail]);
  function closeRecord() {
    clearPanels();
    pushWorkspaceView(back);
  }

  useEffect(() => {
    if (!selectedId) { setDetail(undefined); setDetailProblem(""); return; }
    if (!userId || !selectedId || !selectedVault || !listRoute) return;
    const ctrl = new AbortController();
    setDetailProblem("");
    api<Entry>(entryApi({ id: selectedId, vault: selectedVault }), { signal: ctrl.signal }).then(result => {
      if (!ctrl.signal.aborted) setDetail(result);
    }).catch(error => { if (!ctrl.signal.aborted) { setDetail(undefined); setDetailProblem(messageOf(error)); } });
    return () => ctrl.abort();
  }, [userId, selectedId, selectedVault, selectedVersion, listRoute, revision]);

  const clearPanels = () => { setExcelEntry(undefined); setEditor(undefined); setDuplicating(false); setConfirm(undefined); setDeleteEntry(undefined); setMenu(false); };
  function openEditor(entry: Entry, duplicate = false) {
    setDuplicating(duplicate);
    setEditor(entry);
  }
  function authenticated(next: Session) {
    setSessionToken(next.csrf);
    setSession(next);
    setNotice("");
    setProblem("");
    setRevision(value => value + 1);
    clearPanels();
    router.replace(next.user.mustChangePassword ? "/sifre-degistir" : mode?.ldapTestOnly ? "/yonetim/ldap" : "/");
  }
  function signedOut(reason = "") {
    setSessionToken();
    setSession(null);
    setVaults(undefined);
    setEntries([]);
    setDetail(undefined);
    setNotice(reason);
    setProblem("");
    clearPanels();
    void api<Mode>("/auth/mode").then(setMode).catch(() => undefined);
    router.replace("/login");
  }
  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
      signedOut();
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) notify(messageOf(error), "error");
    }
  }
  function directorySaved(values: DirectoryConfig) {
    setMode(current => ({ preview: Boolean(current?.preview), enabled: values.enabled }));
    if (values.signedOut) signedOut("Kimlik modu değişti ve bu oturum kapatıldı.");
  }
  async function saveEntry(draft: EntryMutation) {
    if (!editor) return;
    const saved = await api<Entry>(`${entryApi(editor)}${duplicating ? "/duplicate" : ""}`, { method: duplicating || !editor.id ? "POST" : "PATCH", data: draft });
    setEditor(undefined);
    setDuplicating(false);
    setDetail(undefined);
    setEntries(current => [saved, ...current.filter(entry => entry.id !== saved.id)]);
    setRevision(value => value + 1);
    notify(duplicating ? "Kayıt çoğaltıldı." : "Kayıt kaydedildi.");
    pushWorkspaceView(recordPath(saved));
  }
  async function archiveEntry(entry: Entry) {
    setArchiving(true);
    try {
      await api(`${entryApi(entry)}/archive`, { method: "PATCH", data: { version: entry.version, archived: !entry.archived } });
      setConfirm(undefined);
      setEntries(current => current.map(item => item.id === entry.id ? { ...item, archived: !entry.archived, version: item.version + 1 } : item));
      setRevision(value => value + 1);
      notify(entry.archived ? "Kayıt arşivden çıkarıldı." : "Kayıt arşivlendi.");
      pushWorkspaceView(back);
    } catch (error) {
      setConfirm(undefined);
      notify(messageOf(error), "error");
    } finally {
      setArchiving(false);
    }
  }
  function navLink(href: string, icon: IconName, label: string, active: boolean, count?: number) {
    return <Link href={href} className={`nav-link ${active ? "active" : ""}`} aria-current={active ? "page" : undefined} onClick={clearPanels}>
      <Icon name={icon} /><span>{label}</span>{count !== undefined && <small>{count}</small>}
    </Link>;
  }
  async function permanentlyDelete() {
    if (!deleteEntry || deleteName !== deleteEntry.title || archiving) return;
    setArchiving(true);
    try {
      await api(entryApi(deleteEntry), { method: "DELETE", data: { version: deleteEntry.version } });
      setDeleteEntry(undefined);
      setEntries(current => current.filter(item => item.id !== deleteEntry.id));
      setDetail(undefined);
      setRevision(value => value + 1);
      pushWorkspaceView(back);
      notify("Kayıt silindi.");
    } catch (error) {
      notify(messageOf(error), "error");
    } finally {
      setArchiving(false);
    }
  }

  function vaultUpdated(saved: Vault) {
    setVaults(current => current?.map(vault => vault.id === saved.id ? saved : vault));
  }
  function vaultDeleted(id: string) {
    clearPanels();
    setDetail(undefined);
    setVaults(current => current?.filter(vault => vault.id !== id));
    setEntries(current => current.filter(entry => entry.vault !== id));
    notify("Kasa ve içindeki kayıtlar silindi.");
    pushWorkspaceView("/yonetim/kasalar");
  }

  if (session === undefined) return <main className="screen boot-screen" aria-busy="true"><p role="status">Kasa açılıyor…</p></main>;
  if (!user) return <Login mode={mode} onLogin={authenticated} notice={notice} />;
  if (mustChange || pathname === "/sifre-degistir") return <PasswordScreen forced={Boolean(mustChange)} onChanged={authenticated} onLogout={() => void logout()} />;
  const initials = user.name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toLocaleUpperCase("tr-TR");

  return <PreferencesProvider key={user.id} disabled={mode?.ldapTestOnly}><div className="workspace">
    {menu && <button aria-label="Menüyü kapat" className="mobile-overlay" onClick={() => setMenu(false)} />}
    <aside className={`sidebar ${menu ? "open" : ""}`}>
      <Link href="/" onClick={clearPanels} className="brand-link"><Brand /></Link>
      <nav className="navigation" aria-label="Ana menü">
        <p className="nav-label">Çalışma alanı</p>
        {navLink("/", "grid", "Ana sayfa", pathname === "/")}
        {!mode?.ldapTestOnly && navLink("/kisisel-kasam", "lock", "Kişisel kasam", pathname.startsWith("/kisisel-kasam"))}
        {navLink("/arsiv", "archive", "Arşiv", archived)}
        <div className="nav-section-title"><p className="nav-label">Kasalar</p></div>
        {visible.map(vault => <div key={vault.id}>{navLink(vaultPath(vault.id), vault.icon, vault.name, route[0] === "kasalar" && !accessRoute && vault.id === activeVault?.id,
          entries.filter(item => item.vault === vault.id && !item.archived).length)}</div>)}
        {!visible.length && <p className="nav-empty">Kasaların burada görünecek.</p>}
        {(isAdmin || hasManagedVault) && <>
          <p className="nav-label management-label">Yönetim</p>
          {!mode?.ldapTestOnly && navLink("/yonetim/kasalar", "settings", "Kasa yönetimi", vaultManagementRoute || accessRoute)}
          {isAdmin && <>
            {!mode?.ldapTestOnly && navLink("/yonetim/kullanicilar", "users", "Kullanıcılar", pathname === "/yonetim/kullanicilar")}
            {navLink("/yonetim/ldap", "settings", "LDAP ayarları", pathname === "/yonetim/ldap")}
          </>}
        </>}
      </nav>
      <div className="sidebar-bottom">
        <div className="account"><span className="avatar">{initials}</span><div><strong>{user.name}</strong><small>{superadmin ? "Korumalı süperadmin" : roleNames[user.role]}</small></div></div>
        <div className="account-actions">
          {user.source === "LOCAL" && <Link href="/sifre-degistir" onClick={clearPanels}><Icon name="key" size={16} /><span>Şifre değiştir</span></Link>}
          <button type="button" className="logout-button" onClick={() => void logout()}><Icon name="logout" size={16} /><span>Çıkış yap</span></button>
        </div>
      </div>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <button className="icon-button mobile-menu-button" aria-label="Menüyü aç" onClick={() => setMenu(true)}><Icon name="menu" /></button>
        <div className="breadcrumb"><span>{isManagement ? "Yönetim" : "Çalışma alanı"}</span><Icon name="chevron" size={15} /><strong>{title}</strong></div>
        <div className="topbar-actions">{mode?.preview ? <Badge>Örnek veriler</Badge> : <span className="session-indicator"><span />{user.source === "LDAP" ? "Dizin oturumu" : "Yerel oturum"}</span>}<ThemeToggle /></div>
      </header>
      <main className="screen-layout">
        {workspaceMode ? <>
          <EntryList scope={archived ? "archive" : `vault:${vaultId}`} key={archived ? "archive" : vaultId} entries={list} selected={selected} title={title}
            exportConfig={!archived && canManage && activeVault ? { vaultId: activeVault.id, name: activeVault.name, entries: entries.filter(entry => entry.vault === activeVault.id) } : undefined}
            manageHref={!archived && canManage && activeVault ? vaultManagementPath(activeVault.id, "erisim") : undefined}
            description={archived ? "Arşivlenen ve erişebildiğin kayıtlar." : activeVault!.description}
            onCreate={!archived && canWrite && activeVault ? () => openEditor({ id: "", vault: activeVault.id, title: "",
              kind: activeVault.id === "veritabani" ? "Veritabanı" : "Web erişimi",
              environment: "Üretim", tags: [], updatedAt: "", updatedBy: "", version: 0 }) : undefined} onOpen={entry => { setRecordReturn(undefined); clearPanels(); setDetail(undefined); setDetailProblem(""); pushWorkspaceView(recordPath(entry)); }} />
          {(editor || recordId) && <EntryDialog title={editor ? duplicating ? "Kaydı çoğalt" : editor.id ? "Kaydı düzenle" : "Yeni kayıt" : selected?.title ?? "Kayıt ayrıntısı"} onClose={closeRecord}>
          {editor ? <EntryEditor key={`${duplicating ? "duplicate" : "edit"}-${editor.id || "new"}`} entry={editor} duplicate={duplicating} tagSuggestions={[...new Set(entries.flatMap(entry => entry.tags))].sort((a, b) => a.localeCompare(b, "tr"))} onSave={saveEntry} onCancel={() => { setEditor(undefined); setDuplicating(false); }} />
            : actualDetail ? <EntryDetails key={`${user.id}-${actualDetail.id}-${actualDetail.version}`} entry={actualDetail}
              readableFields={fieldsByKind[actualDetail.kind].filter(field => actualDetail.fields?.includes(field))}
              read={readField}
              onExport={selectedAccess === "MANAGE" ? () => setExcelEntry(actualDetail) : undefined}
              notify={notify} onEdit={canChangeSelection && !archived ? () => openEditor(actualDetail) : undefined}
              onDuplicate={canChangeSelection && !actualDetail.archived ? () => openEditor(actualDetail, true) : undefined}
              onArchive={canChangeSelection ? () => setConfirm(actualDetail) : undefined} onDelete={superadmin ? () => { setDeleteEntry(actualDetail); setDeleteName(""); } : undefined} />
              : <section className="detail" aria-label="Kayıt ayrıntısı">{selected && !detailProblem ? <RecordSkeleton /> :
                <><Empty icon="note" title={recordId ? "Kayıt açılamadı" : "Kayıt seçilmedi"}>{detailProblem || "Listeden erişebildiğin bir kaydı açabilirsin."}</Empty>
                  {recordId && <button className="button outline" onClick={closeRecord}>Kayıt listesi</button>}</>}</section>}
          </EntryDialog>}
        </> : <Suspense fallback={<p className="screen muted" role="status">Sayfa yükleniyor…</p>}>
          {pathname === "/yonetim/ldap" && isAdmin ? <DirectoryScreen user={user} preview={Boolean(mode?.preview)} testOnly={mode?.ldapTestOnly} onSaved={directorySaved} />
            : pathname.startsWith("/kisisel-kasam") && !mode?.ldapTestOnly ? <PersonalVault key={user.id} userId={user.id} pathname={pathname} />
            : pathname === "/yonetim/kasalar/yeni" && isAdmin && !mode?.ldapTestOnly ? <VaultCreate user={user} />
            : pathname === "/yonetim/kullanicilar" && isAdmin ? <UsersScreen current={user} />
            : !vaults ? <p className="screen muted" role="status">{problem || "Kasalar yükleniyor…"}</p>
            : (vaultManagementRoute || accessRoute) && !mode?.ldapTestOnly && (isAdmin || hasManagedVault) ? <VaultManagement vaults={visible} current={user} selectedId={vaultManagementRoute ? route[2] : route[1]} legacyAccess={accessRoute} canCreate={isAdmin} onUpdated={vaultUpdated} onDeleted={vaultDeleted} />
            : pathname === "/" ? <VaultHome onOpen={entry => { setRecordReturn({ id: entry.id, path: "/" }); clearPanels(); setDetail(undefined); pushWorkspaceView(recordPath(entry)); }} entries={entries} vaults={visible} loading={!vaults} canCreate={isAdmin && !mode?.ldapTestOnly} superadmin={superadmin && !mode?.ldapTestOnly} />
            : <Empty icon="shield" title="Bu sayfa açılamadı">Yan menüden erişebildiğin bir kasa veya yönetim ekranı seç.</Empty>}
        </Suspense>}
      </main>
      {workspaceMode && !archived && activeVault && <footer className="workspace-footer"><Icon name="shield" size={15} /><span>Kasa yetkin</span><Badge tone={canManage ? "prod" : "neutral"}>{levelNames[activeVault.level]}</Badge></footer>}
    </div>
    {excelEntry && <ExcelExport single={excelEntry} vaultId={excelEntry.vault} name={visible.find(vault => vault.id === excelEntry.vault)?.name ?? "Kasa"} entries={entries.filter(entry => entry.vault === excelEntry.vault)} onClose={() => setExcelEntry(undefined)} />}
    {confirm && <Dialog title={confirm.archived ? "Kayıt arşivden çıkarılsın mı?" : "Kayıt arşivlensin mi?"} onClose={() => { if (!archiving) setConfirm(undefined); }}>
      <p>{confirm.title}</p>
      <div className="form-actions"><button autoFocus className="button outline" disabled={archiving} onClick={() => setConfirm(undefined)}>Vazgeç</button>
        <button className="button primary" disabled={archiving} onClick={() => void archiveEntry(confirm)}>{confirm.archived ? "Arşivden çıkar" : "Arşivle"}</button></div>
    </Dialog>}
    {deleteEntry && <Dialog title="Kayıt kalıcı olarak silinsin mi?" onClose={() => { if (!archiving) setDeleteEntry(undefined); }}>
      <form className="form-card" onSubmit={event => { event.preventDefault(); void permanentlyDelete(); }}>
        <p>Bu kaydın tüm içeriği silinecek. Onaylamak için kayıt başlığını yaz.</p>
        <label>Kayıt başlığı<input required autoComplete="off" placeholder={deleteEntry.title} value={deleteName} onChange={event => setDeleteName(event.target.value)} /></label>
        <div className="form-actions"><button type="button" className="button outline" disabled={archiving} onClick={() => setDeleteEntry(undefined)}>Vazgeç</button>
          <button className="button primary" disabled={archiving || deleteName !== deleteEntry.title}>Kalıcı olarak sil</button></div>
      </form>
    </Dialog>}
  </div></PreferencesProvider>;
}
