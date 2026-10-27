"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

// The portal follows the phone's theme unless the patient picks one (#142).
// Stored under the app's own key (theme-provider.tsx) as "light", "dark" or
// "system"; nothing stored means "system" here, while the cabinet app keeps
// its light default.

const KEY = "nm-theme";
type Choice = "system" | "light" | "dark";

// Pre-paint, like ThemeScript: an inline script during HTML parsing. React
// never runs a <script> created in a client render, so the type flips to
// text/plain there (see theme-script.tsx).
const INIT = `(function(){try{var t=localStorage.getItem("${KEY}");if(!t||t==="system"){document.documentElement.classList.toggle("dark",matchMedia("(prefers-color-scheme: dark)").matches)}}catch(e){}})();`;

export function PortalThemeScript() {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: INIT }}
    />
  );
}

function apply(choice: Choice) {
  const dark = choice === "dark" || (choice === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

const OPTIONS: { value: Choice; label: string }[] = [
  { value: "system", label: "Ca telefonul" },
  { value: "light", label: "Luminos" },
  { value: "dark", label: "Întunecat" },
];

// The stored choice as an external store: the server renders "system", the
// browser reads localStorage, and every tab follows a change.
const listeners = new Set<() => void>();
function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener("storage", cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
  };
}
function readChoice(): Choice {
  try {
    const stored = localStorage.getItem(KEY);
    return stored === "light" || stored === "dark" ? stored : "system";
  } catch {
    return "system"; // No storage (private mode): the phone's theme it is.
  }
}

export function ThemeChoice() {
  const choice = React.useSyncExternalStore(subscribe, readChoice, () => "system" as Choice);
  const pick = (c: Choice) => {
    try {
      localStorage.setItem(KEY, c);
    } catch {
      // Applied for this visit only.
    }
    apply(c);
    listeners.forEach((cb) => cb());
  };
  return (
    <div role="radiogroup" aria-label="Aspect" className="grid grid-cols-3 rounded-[var(--r-seg)] bg-surface-deep/70 p-0.5 lg:border lg:border-border lg:bg-surface-card">
      {OPTIONS.map((o) => {
        const on = choice === o.value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => pick(o.value)}
            className={cn(
              "min-h-9 truncate px-2 font-mono text-xs uppercase tracking-[0.04em] transition-colors duration-150",
              on
                ? "rounded-[calc(var(--r-seg)-2px)] bg-card text-foreground shadow-[0_1px_3px_rgba(0,0,0,0.12)] lg:rounded-none lg:bg-ink lg:text-white lg:shadow-none"
                : "text-muted-foreground lg:text-foreground",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}
