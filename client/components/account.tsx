"use client";

import { useEffect, useId, useState, type FormEvent } from "react";
import { WorkspaceLink as Link } from "./workspace-link";
import { api, messageOf, type Mode, type Session } from "../lib/api";
import { Brand, Icon } from "./ui";
import { VaultIllustration } from "./brand";
import { notify, NotificationMessage, useFeedback } from "./notifications";

function AccountLayout({ children }: { children: React.ReactNode }) {
  return <main className="account-page">
    <div className="account-shell">
      <section className="account-intro" aria-label="InnoVault hakkında">
        <Brand />
        <div className="account-intro-copy">
          <h2>Erişim bilgilerin,<br /><span>güvenli bir yerde.</span></h2>
          <p>Uygulama, sunucu ve veritabanı erişimlerini ekibinle aynı kasada yönet.</p>
        </div>
        <VaultIllustration />
        <div className="account-resource-types" aria-label="Saklanabilen erişim bilgileri">
          <span><Icon name="grid" size={15} />Uygulamalar</span><span><Icon name="server" size={15} />Sunucular</span><span><Icon name="database" size={15} />Veritabanları</span>
        </div>
      </section>
      <section className="account-panel" aria-label="Hesap erişimi"><div className="account-form-content">{children}</div></section>
    </div>
    <footer className="account-footer"><span>Innova</span><span>Kurum içi kullanım</span></footer>
  </main>;
}

export function Login({ mode, onLogin, notice }: { mode?: Mode; onLogin: (session: Session) => void; notice?: string }) {
  const [ready, setReady] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const inputId = useId();
  const [busy, setBusy] = useState(false);
  const [, setError] = useFeedback<string>("");
  useEffect(() => setReady(true), []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setShowPassword(false);
    setError("");
    try {
      onLogin(await api<Session>("/auth/login", { method: "POST", data: { username, password } }));
    } catch (error) {
      setError(messageOf(error));
      setPassword("");
    } finally {
      setBusy(false);
    }
  }

  return <AccountLayout>
    <span className="account-eyebrow">INNOVAULT’A GİRİŞ</span>
    <h1>Hoş geldiniz.</h1>
    <p className="account-description">{mode?.enabled ? "Devam etmek için kurumsal hesabınızla giriş yapın." : "Kasalarınıza ulaşmak için hesabınızla giriş yapın."}</p>
    {mode && <div className="account-auth-method"><Icon name={mode.enabled ? "users" : "shield"} size={15} /><span>{mode.enabled ? "Active Directory / LDAP" : "Yerel hesap"}</span></div>}
    <form className="auth-form" onSubmit={submit} aria-busy={busy}>
      <label htmlFor={`${inputId}-username`}>Kullanıcı adı</label>
      <input id={`${inputId}-username`} autoComplete="username" autoCapitalize="none" spellCheck={false} placeholder="Kullanıcı adınızı girin" required disabled={busy} value={username} onChange={event => setUsername(event.target.value)} />
      <label htmlFor={`${inputId}-password`}>Şifre</label>
      <div className="account-password-field"><input id={`${inputId}-password`} type={showPassword ? "text" : "password"} autoComplete="current-password" placeholder="Şifrenizi girin" required disabled={busy} value={password} onChange={event => setPassword(event.target.value)} />
        <button type="button" className="icon-button" disabled={busy} aria-label={`Şifreyi ${showPassword ? "gizle" : "göster"}`} aria-pressed={showPassword} onClick={() => setShowPassword(value => !value)}><Icon name={showPassword ? "hide" : "eye"} size={18} /></button>
      </div>
      {notice && <NotificationMessage>{notice}</NotificationMessage>}
      <button className="button primary account-submit" disabled={!ready || busy} type="submit"><span>{busy ? "Giriş yapılıyor…" : "Giriş yap"}</span><Icon name={busy ? "loader" : "chevron"} size={18} /></button>
    </form>
    <p className="account-access-note"><Icon name="lock" size={15} /><span>Erişim yetkileri kurumunuz tarafından yönetilir.</span></p>
    {mode?.preview && <details className="preview-credentials"><summary>Örnek giriş bilgileri</summary>
      <dl><dt>Kurtarma yöneticisi</dt><dd>kurtarma · Ornek-Kurtarma-2026!</dd>
        <dt>Yerel örnek hesaplar</dt><dd>ece.yilmaz, deniz.kaya veya mert.aydin · Ornek-Yerel-2026!</dd>
        <dt>Eklenen örnek dizin hesapları</dt><dd>Ornek-Dizin-2026!</dd></dl>
    </details>}
  </AccountLayout>;
}

export function PasswordScreen({ forced, onChanged, onLogout }: { forced: boolean; onChanged: (session: Session) => void; onLogout: () => void }) {
  const [currentPassword, setCurrent] = useState("");
  const [newPassword, setNew] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [, setError] = useFeedback<string>("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (newPassword !== confirmation) return setError("Yeni şifreler eşleşmiyor.");
    setBusy(true);
    setError("");
    try {
      onChanged(await api<Session>("/auth/password", { method: "POST", data: { currentPassword, newPassword } }));
      notify("Şifren değiştirildi.");
    } catch (error) {
      setError(messageOf(error));
    } finally {
      setBusy(false);
    }
  }
  return <AccountLayout>
    <span className="account-eyebrow">HESAP GÜVENLİĞİ</span>
    <h1>Şifre değiştir</h1>
    <p className="account-description">{forced ? "Devam etmek için geçici şifreni değiştir." : "Yeni şifren en az 12 karakter olmalı."}</p>
    <form className="auth-form" onSubmit={submit}>
      <label>{forced ? "Geçici şifre" : "Mevcut şifre"}<input type="password" autoComplete="current-password" required value={currentPassword} onChange={event => setCurrent(event.target.value)} /></label>
      <label>Yeni şifre<input type="password" autoComplete="new-password" minLength={12} required value={newPassword} onChange={event => setNew(event.target.value)} /></label>
      <label>Yeni şifre tekrar<input type="password" autoComplete="new-password" minLength={12} required value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>
      <button className="button primary" disabled={busy} type="submit">Şifreyi değiştir</button>
    </form>
    {forced ? <button className="button subtle" onClick={onLogout}>Çıkış yap</button> : <Link className="button subtle" href="/">Kasaya dön</Link>}
  </AccountLayout>;
}
