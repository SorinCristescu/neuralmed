import * as React from "react";

// Landing language (RO primary, EN secondary — DECISIONS.md § Copy),
// persisted like the artifact's `meddo-lang` key. Display switching is
// CSS-only (data-lang on #meddo-root, see landing.css); this store exists
// for the pieces CSS can't reach: the toggle's active state and the name
// input's placeholder. Server snapshot is "ro" so hydration always matches
// the server-rendered attribute.

export type LandingLang = "ro" | "en";

const LANG_KEY = "meddo-lang";
const listeners = new Set<() => void>();

// In-memory truth once the user toggles — keeps the switch working even
// when localStorage is blocked (private mode); storage only adds reload
// persistence.
let current: LandingLang | null = null;

function readLang(): LandingLang {
  if (current) return current;
  try {
    return window.localStorage.getItem(LANG_KEY) === "en" ? "en" : "ro";
  } catch {
    return "ro";
  }
}

export function setLandingLang(lang: LandingLang) {
  current = lang;
  try {
    window.localStorage.setItem(LANG_KEY, lang);
  } catch {
    // storage blocked — `current` still carries it for this page view
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useLandingLang(): LandingLang {
  return React.useSyncExternalStore(subscribe, readLang, () => "ro");
}
