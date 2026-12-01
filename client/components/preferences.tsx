"use client";

import { createContext, useContext, useEffect, useState, type ReactNode, type Dispatch, type SetStateAction } from "react";
import { api, messageOf } from "../lib/api";
import type { Entry } from "../lib/vault";
import { notify } from "./notifications";
import { Icon } from "./ui";

export const normalizeSearch = (value: string) => value.toLocaleLowerCase("tr-TR").normalize("NFD").replace(/\p{Diacritic}/gu, "").replaceAll("ı", "i");
export function matchesSearch(query: string, text: string) {
  const haystack = normalizeSearch(text);
  return normalizeSearch(query).trim().split(/\s+/).every(word => haystack.includes(word));
}
type Preferences = { query: string; environment: string; kind: string; view: "cards" | "list"; sort: string };
const defaults: Preferences = { query: "", environment: "Tüm ortamlar", kind: "Tüm türler", view: "cards", sort: "Son güncellenen" };
type Favorites = { shared: string[]; personal: string[] };
type Context = {
  favorites: Favorites; ready: boolean; pending: string[]; toggle: (entry: Entry) => void;
  preferences: Record<string, Preferences>; setPreferences: Dispatch<SetStateAction<Record<string, Preferences>>>;
};
const PreferencesContext = createContext<Context | undefined>(undefined);
export function PreferencesProvider({ children, disabled }: { children: ReactNode; disabled?: boolean }) {
  const [favorites, setFavorites] = useState<Favorites>({ shared: [], personal: [] });
  const [ready, setReady] = useState(false);
  const [pending, setPending] = useState<string[]>([]);
  const [preferences, setPreferences] = useState<Record<string, Preferences>>({});
  useEffect(() => {
    if (disabled) return;
    const controller = new AbortController();
    api<Favorites>("/favorites", { signal: controller.signal }).then(value => { if (!controller.signal.aborted) { setFavorites(value); setReady(true); } })
      .catch(error => { if (!controller.signal.aborted) notify(messageOf(error), "error"); });
    return () => controller.abort();
  }, [disabled]);
  async function toggle(entry: Entry) {
    if (!ready || pending.includes(entry.id)) return;
    const scope = entry.vault === "personal" ? "personal" : "shared";
    const favorite = !favorites[scope].includes(entry.id);
    setPending(current => [...current, entry.id]);
    try {
      await api(`/favorites/${scope}/${entry.id}`, { method: "PUT", data: { favorite } });
      setFavorites(current => ({ ...current, [scope]: favorite ? [...new Set([...current[scope], entry.id])] : current[scope].filter(id => id !== entry.id) }));
    } catch (error) { notify(messageOf(error), "error"); }
    finally { setPending(current => current.filter(id => id !== entry.id)); }
  }
  return <PreferencesContext.Provider value={{ favorites, ready: ready && !disabled, pending, toggle, preferences, setPreferences }}>{children}</PreferencesContext.Provider>;
}
export const useFavorites = () => useContext(PreferencesContext);
export function useListPreferences(scope: string) {
  const context = useContext(PreferencesContext);
  const [local, setLocal] = useState(defaults);
  const value = context?.preferences[scope] ?? local;
  function update(next: Partial<Preferences>) {
    if (context) context.setPreferences(current => ({ ...current, [scope]: { ...(current[scope] ?? defaults), ...next } }));
    else setLocal(current => ({ ...current, ...next }));
  }
  return [value, update] as const;
}
export function FavoriteButton({ entry }: { entry: Entry }) {
  const context = useFavorites();
  if (!context || entry.archived) return null;
  const active = context.favorites[entry.vault === "personal" ? "personal" : "shared"].includes(entry.id);
  return <button type="button" className={`icon-button favorite-button ${active ? "is-favorite" : ""}`} aria-label={`${entry.title} ${active ? "favorilerden çıkar" : "favorilere ekle"}`} title={active ? "Favorilerden çıkar" : "Favorilere ekle"} aria-pressed={active} disabled={!context.ready || context.pending.includes(entry.id)} onClick={() => context.toggle(entry)}><Icon name={context.pending.includes(entry.id) ? "loader" : "star"} size={19} /></button>;
}
