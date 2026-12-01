"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { WorkspaceLink as Link } from "./workspace-link";
import { usePathname, useSearchParams } from "next/navigation";
import { Icon, type IconName } from "./ui";

export function usePageQuery() {
  const path = usePathname();
  const query = useSearchParams();
  function address(values: Record<string, string | null>) {
    const parameters = new URLSearchParams(query.toString());
    for (const [key, value] of Object.entries(values)) {
      if (value) parameters.set(key, value);
      else parameters.delete(key);
    }
    const suffix = parameters.toString();
    return `${path}${suffix ? `?${suffix}` : ""}`;
  }
  function replace(values: Record<string, string | null>) {
    // history.replaceState, Next.js rotasıyla eşleşen tarayıcı önekini korur.
    const value = address(values);
    const suffix = value.slice(path.length);
    window.history.replaceState(null, "", `${window.location.pathname}${suffix}`);
  }
  return { query, address, replace };
}

export function AdminTitle({ icon, title, description, action }: { icon: IconName; title: string; description: string; action?: ReactNode }) {
  return <div className="screen-title admin-title"><span className="tile detail-tile"><Icon name={icon} size={24} /></span><div><h1>{title}</h1><p>{description}</p></div>{action}</div>;
}

export function PageTabs({ label, tabs }: { label: string; tabs: { name: string; href: string; active: boolean }[] }) {
  return <nav className="page-tabs" aria-label={label}>{tabs.map(tab => <Link key={tab.name} href={tab.href} scroll={false} aria-current={tab.active ? "page" : undefined}>{tab.name}</Link>)}</nav>;
}

export function Feedback({ error, children }: { error?: boolean; children: ReactNode }) {
  return <p className={`feedback ${error ? "error" : ""}`} role={error ? "alert" : "status"}>{children}</p>;
}

export function Dialog({ title, children, onClose, className = "" }: { title: string; children: ReactNode; onClose: () => void; className?: string }) {
  const element = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = element.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return <dialog ref={element} className={`card modal native-dialog ${className}`} aria-label={title} onCancel={event => { event.preventDefault(); onClose(); }}>
    <h2>{title}</h2>{children}
  </dialog>;
}
