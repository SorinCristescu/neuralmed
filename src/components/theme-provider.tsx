"use client";

import * as React from "react";

// Class-based theming without next-themes (its injected <script> element is
// flagged by React 19/Next 16: "Encountered a script tag while rendering
// React component"). Light is the NM default; dark uses the DS dark-section
// palette; no system-preference tracking — the physician's explicit choice
// wins. localStorage is the store, exposed through useSyncExternalStore
// (repo convention — see preferences.tsx). The pre-paint class is applied
// by <ThemeScript/> (theme-script.tsx) in the root layout.

export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "nm-theme";
// next-themes' old default key — read once so existing users keep their choice.
const LEGACY_STORAGE_KEY = "theme";

const listeners = new Set<() => void>();

function readTheme(): Theme {
  try {
    const stored =
      localStorage.getItem(THEME_STORAGE_KEY) ??
      localStorage.getItem(LEGACY_STORAGE_KEY);
    return stored === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

function subscribe(callback: () => void) {
  listeners.add(callback);
  // Cross-tab sync.
  const onStorage = (e: StorageEvent) => {
    if (e.key === THEME_STORAGE_KEY) {
      applyThemeClass(readTheme());
      callback();
    }
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(callback);
    window.removeEventListener("storage", onStorage);
  };
}

function applyThemeClass(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

export function setTheme(theme: Theme) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Storage unavailable (private mode): the class still applies this session.
  }
  applyThemeClass(theme);
  listeners.forEach((cb) => cb());
}

export function useTheme(): { theme: Theme; setTheme: (t: Theme) => void } {
  const theme = React.useSyncExternalStore(subscribe, readTheme, () => "light" as Theme);
  return { theme, setTheme };
}
