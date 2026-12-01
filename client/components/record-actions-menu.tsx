"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Icon } from "./ui";

export function RecordActionsMenu({ onDuplicate, onExport }: { onDuplicate?: () => void; onExport?: () => void }) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const firstFocus = useRef(0);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const items = panel.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    items?.item(firstFocus.current < 0 ? items.length - 1 : 0)?.focus();
    const outside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  if (!onDuplicate && !onExport) return null;
  function choose(action: () => void) {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
    action();
  }
  return <div className="record-actions-menu" ref={container}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
    onKeyDown={event => {
      if (!open) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault(); firstFocus.current = event.key === "ArrowUp" ? -1 : 0; setOpen(true);
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus({ preventScroll: true }); return;
      }
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
        event.preventDefault();
        const items = Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (current + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
        items[next]?.focus();
      }
    }}>
    <button ref={button} type="button" className="icon-button" aria-label="Diğer kayıt işlemleri" title="Diğer işlemler" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => { firstFocus.current = 0; setOpen(value => !value); }}><Icon name="more" size={20} /></button>
    {open && <div ref={panel} id={id} className="record-actions-panel" role="menu" aria-label="Diğer kayıt işlemleri">
      {onDuplicate && <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(onDuplicate)}><Icon name="copy" size={16} /><span>Çoğalt</span></button>}
      {onExport && <button type="button" role="menuitem" tabIndex={-1} onClick={() => choose(onExport)}><Icon name="download" size={16} /><span>Excel’e aktar</span></button>}
    </div>}
  </div>;
}
