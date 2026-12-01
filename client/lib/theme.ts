export const themeKey = "kurum-kasa-theme";

export const restoreTheme = `try {
  const theme = localStorage.getItem(${JSON.stringify(themeKey)});
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {}`;
