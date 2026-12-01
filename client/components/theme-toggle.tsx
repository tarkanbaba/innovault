"use client";

import { useEffect, useState } from "react";
import { themeKey } from "../lib/theme";
import { Icon } from "./ui";

export function ThemeToggle() {
  const [dark, setDark] = useState<boolean>();
  useEffect(() => {
    const preference = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => {
      const theme = document.documentElement.dataset.theme;
      setDark(theme ? theme === "dark" : preference.matches);
    };
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  function select(next: "light" | "dark") {
    document.documentElement.dataset.theme = next;
    setDark(next === "dark");
    try {
      localStorage.setItem(themeKey, next);
    } catch {
      // Depolama kapalıysa tema bu sayfa açıkken kullanılabilir.
    }
  }

  return <div className="theme-switch" role="group" aria-label="Görünüm teması">
    <button type="button" aria-label="Açık tema" aria-pressed={dark === false} disabled={dark === undefined} onClick={() => select("light")}><Icon name="sun" size={16} /><span>Açık</span></button>
    <button type="button" aria-label="Koyu tema" aria-pressed={dark === true} disabled={dark === undefined} onClick={() => select("dark")}><Icon name="moon" size={16} /><span>Koyu</span></button>
  </div>;
}
