export type ThemeMode = "dark" | "light";

const STORAGE_KEY = "triathlon.theme";

export function readStoredTheme(): ThemeMode {
  const stored = window.localStorage.getItem(STORAGE_KEY);

  return stored === "light" ? "light" : "dark";
}

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset.theme = mode;
  document.documentElement.style.colorScheme = mode;
  window.localStorage.setItem(STORAGE_KEY, mode);
}
