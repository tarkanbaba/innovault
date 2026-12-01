"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Dialog } from "./admin-ui";

type Guard = { register: (dirty: boolean, busy: boolean) => void; request: (action: () => void) => void };
const Context = createContext<Guard>({ register: () => {}, request: action => action() });
export function FormGuard({ children }: { children: ReactNode }) {
  const current = useRef({ dirty: false, busy: false });
  const [discard, setDiscard] = useState<{ action: () => void }>();
  const register = useCallback((dirty: boolean, busy: boolean) => { current.current = { dirty, busy }; }, []);
  const request = useCallback((action: () => void) => {
    if (current.current.busy) return;
    if (current.current.dirty) setDiscard({ action });
    else action();
  }, []);
  useEffect(() => {
    type TraverseEvent = Event & { navigationType: string; destination: { key: string } };
    const navigation = (window as Window & { navigation?: {
      addEventListener: (type: string, listener: (event: TraverseEvent) => void) => void;
      removeEventListener: (type: string, listener: (event: TraverseEvent) => void) => void;
      traverseTo: (key: string) => unknown;
    } }).navigation;
    if (navigation) {
      const onNavigate = (event: TraverseEvent) => {
        if (event.navigationType !== "traverse" || !event.cancelable || (!current.current.dirty && !current.current.busy)) return;
        event.preventDefault();
        request(() => { register(false, false); navigation.traverseTo(event.destination.key); });
      };
      navigation.addEventListener("navigate", onNavigate);
      return () => navigation.removeEventListener("navigate", onNavigate);
    }
    const checkpoint = { url: window.location.href, state: window.history.state };
    const onBack = (event: PopStateEvent) => {
      if (!current.current.dirty && !current.current.busy) return;
      event.stopImmediatePropagation();
      window.history.pushState(checkpoint.state, "", checkpoint.url);
      request(() => { register(false, false); window.history.back(); });
    };
    window.addEventListener("popstate", onBack, true);
    return () => window.removeEventListener("popstate", onBack, true);
  }, [request, register]);
  return <Context.Provider value={{ register, request }}>{children}{discard && <Dialog title="Değişiklikler kaydedilmedi" onClose={() => setDiscard(undefined)}>
    <p>Formdan çıkarsan kaydetmediğin değişiklikler kaybolacak.</p><div className="form-actions"><button autoFocus className="button outline" onClick={() => setDiscard(undefined)}>Düzenlemeye dön</button><button className="button danger-solid" onClick={() => { register(false, false); setDiscard(undefined); discard.action(); }}>Kaydetmeden çık</button></div>
  </Dialog>}</Context.Provider>;
}
export const useGuard = () => useContext(Context);
export function useFormGuard(dirty: boolean, busy: boolean) {
  const guard = useGuard();
  useEffect(() => { guard.register(dirty, busy); return () => guard.register(false, false); }, [guard.register, dirty, busy]);
  useEffect(() => {
    if (!dirty && !busy) return;
    const prevent = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", prevent);
    return () => window.removeEventListener("beforeunload", prevent);
  }, [dirty, busy]);
  return guard.request;
}
