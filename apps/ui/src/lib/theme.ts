import { createStore } from "zustand/vanilla";

export type Theme = "dark" | "light";

const STORAGE_KEY = "segno.theme";

function readTheme(): Theme {
  try {
    return localStorage.getItem(STORAGE_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function writeTheme(theme: Theme): void {
  try {
    localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Storage unavailable: theme lasts until the window closes.
  }
}

export function applyTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute("content", theme);
}

export const themeStore = createStore<Theme>(() => {
  const initial = readTheme();
  applyTheme(initial);
  return initial;
});

export function setTheme(theme: Theme): void {
  themeStore.setState(theme, true);
  writeTheme(theme);
  applyTheme(theme);
}

export function toggleTheme(): Theme {
  const next: Theme = themeStore.getState() === "dark" ? "light" : "dark";
  setTheme(next);
  return next;
}
