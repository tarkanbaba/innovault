"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./ui";

export type NotificationTone = "success" | "error" | "info";
export type Notify = (text: string, tone?: NotificationTone) => void;
type Notification = { id: number; text: string; tone: NotificationTone };
type FeedbackValue = string | { text: string; error?: boolean } | undefined;

const EMPTY: Notification[] = [];
let notifications = EMPTY;
let nextId = 0;
const listeners = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const snapshot = () => notifications;
const serverSnapshot = () => EMPTY;
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function emit(next: Notification[]) {
  notifications = next;
  listeners.forEach(listener => listener());
}
function dismiss(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  emit(notifications.filter(item => item.id !== id));
}

// Only NotificationStack subscribes: showing or dismissing a message does not
// rerender the workspace or interrupt an in-progress navigation.
export const notify: Notify = (text, tone = "success") => {
  if (!text.trim()) return;
  const id = ++nextId;
  if (notifications.length >= 4) dismiss(notifications[0].id);
  emit([...notifications, { id, text, tone }]);
  timers.set(id, setTimeout(() => dismiss(id), 5_000));
};

// Keep request state for loading/error decisions; deliver each result as an
// event, so repeating the same operation/message starts a fresh five seconds.
export function useFeedback<T extends FeedbackValue>(initial: T, stringTone: NotificationTone = "error"): [T, (value: T) => void] {
  const [value, setValue] = useState(initial);
  const update = useCallback((next: T) => {
    setValue(next);
    if (typeof next === "string") notify(next, stringTone);
    else if (next) notify(next.text, next.error ? "error" : "success");
  }, [stringTone]);
  return [value, update];
}

export function NotificationStack() {
  const items = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  const [host, setHost] = useState<HTMLElement>();
  useEffect(() => {
    // Native modal dialogs occupy the browser's top layer. Mount inside the
    // active dialog so notifications stay visible and their close button works.
    const updateHost = () => {
      const dialogs = document.querySelectorAll<HTMLDialogElement>("dialog[open]");
      const next = dialogs.item(dialogs.length - 1) ?? document.body;
      setHost(current => current === next ? current : next);
    };
    updateHost();
    const observer = new MutationObserver(updateHost);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["open"] });
    return () => observer.disconnect();
  }, []);
  if (!host) return null;
  return createPortal(<section className="notification-stack" aria-label="Bildirimler">
    {items.map(item => <div key={item.id} className={`notification notification-${item.tone}`} role={item.tone === "error" ? "alert" : "status"} aria-atomic="true">
      <span className="notification-icon"><Icon name={item.tone === "success" ? "check" : item.tone === "error" ? "alert" : "info"} size={20} /></span>
      <div className="notification-body"><strong>{item.tone === "success" ? "İşlem başarılı" : item.tone === "error" ? "İşlem tamamlanamadı" : "Bilgilendirme"}</strong><p>{item.text}</p></div>
      <button type="button" className="icon-button notification-close" aria-label="Bildirimi kapat" onClick={() => dismiss(item.id)}><Icon name="close" size={16} /></button>
    </div>)}
  </section>, host);
}

// For a result supplied by props (for example a debounced directory search).
export function NotificationMessage({ children, error = false }: { children: string; error?: boolean }) {
  const previous = useRef("");
  useEffect(() => {
    const key = `${error}:${children}`;
    if (previous.current === key) return;
    previous.current = key;
    notify(children, error ? "error" : "info");
  }, [children, error]);
  return null;
}
