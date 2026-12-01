"use client";

import { useEffect, useId, useRef, useState } from "react";
import { WorkspaceLink as Link } from "./workspace-link";
import { Icon } from "./ui";
import type { Vault } from "../lib/api";

export const vaultManagementPath = (id: string, tab = "genel") => `/yonetim/kasalar/${id}${tab === "genel" ? "" : `?sekme=${tab}`}`;

export function VaultMenu({ vault, superadmin }: { vault: Vault; superadmin: boolean }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("keydown", escape); };
  }, [open]);
  return <div className="vault-menu" ref={container} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}>
    <button ref={button} type="button" className="icon-button" aria-label={`${vault.name} kasa menüsü`} aria-expanded={open} aria-controls={id} title="Kasa menüsü" onClick={() => setOpen(value => !value)}><Icon name="more" size={21} /></button>
    {open && <div className="vault-menu-panel" id={id} onClick={() => setOpen(false)}>
      <Link href={vaultManagementPath(vault.id, "erisim")}><Icon name="users" size={16} />Erişimi yönet</Link>
      <Link href={vaultManagementPath(vault.id)}><Icon name="settings" size={16} />Genel bilgiler</Link>
      {superadmin && <Link href={vaultManagementPath(vault.id, "islemler")}><Icon name="shield" size={16} />Kasa işlemleri</Link>}
    </div>}
  </div>;
}
