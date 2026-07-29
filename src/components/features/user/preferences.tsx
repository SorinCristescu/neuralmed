"use client";

import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme, type Theme } from "@/components/theme-provider";

import { NMSwitch } from "@/components/nm/switch";
import {
  setTooltipsEnabled,
  useTooltipsEnabled,
} from "@/lib/tooltip-preference";
import { cn } from "@/lib/utils";

type SegmentedOption = {
  value: string;
  // Accessible name — the visible text when no icon is given, and the
  // sr-only/title label when an icon replaces it.
  label: string;
  icon?: React.ReactNode;
};

function Segmented({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: string;
  options: SegmentedOption[];
  onChange: (v: string) => void;
  ariaLabel: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className="inline-flex w-fit border border-border"
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          aria-label={o.icon ? o.label : undefined}
          title={o.icon ? o.label : undefined}
          onClick={() => onChange(o.value)}
          className={cn(
            "flex items-center justify-center px-4 py-2 font-mono text-xs font-medium uppercase tracking-[0.04em] transition-colors duration-150 ease-out outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring",
            value === o.value
              ? "bg-primary text-primary-foreground"
              : "bg-card text-foreground hover:bg-surface-card",
          )}
        >
          {o.icon ?? o.label}
        </button>
      ))}
    </div>
  );
}

// Hydration-safe "mounted" flag without setState-in-effect.
const emptySubscribe = () => () => {};
function useMounted() {
  return React.useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false,
  );
}

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  if (!mounted) return null; // theme is unknown until hydration

  return (
    <Segmented
      ariaLabel="Temă"
      value={theme}
      onChange={(v) => setTheme(v as Theme)}
      options={[
        { value: "light", label: "Luminos", icon: <Sun className="size-4" /> },
        { value: "dark", label: "Întunecat", icon: <Moon className="size-4" /> },
      ]}
    />
  );
}

// App-wide tooltip opt-out. Takes effect immediately and everywhere — the
// shared TooltipContent reads the same store, so nothing needs a reload.
export function TooltipToggle() {
  const enabled = useTooltipsEnabled();

  return (
    <div className="flex items-center gap-3">
      {/* md: matches the height of the Temă and Limbă controls above it. */}
      <NMSwitch
        id="tooltips-enabled"
        size="md"
        checked={enabled}
        aria-label="Sfaturi contextuale"
        onCheckedChange={setTooltipsEnabled}
      />
      <label htmlFor="tooltips-enabled" className="text-sm">
        Afișează sfaturile contextuale
        <span className="block text-xs text-muted-foreground">
          Explicațiile scurte care apar când țineți cursorul pe un buton.
        </span>
      </label>
    </div>
  );
}

// Language preference lives in a cookie; exposed as an external store so
// the toggle reads/writes it without effects.
const LANG_COOKIE = "nm-lang";
const langListeners = new Set<() => void>();

function readLang(): string {
  return (
    document.cookie
      .split("; ")
      .find((c) => c.startsWith(`${LANG_COOKIE}=`))
      ?.split("=")[1] ?? "ro"
  );
}

function subscribeLang(cb: () => void) {
  langListeners.add(cb);
  return () => langListeners.delete(cb);
}

export function LanguageToggle() {
  const lang = React.useSyncExternalStore(subscribeLang, readLang, () => "ro");

  function handleChange(value: string) {
    document.cookie = `${LANG_COOKIE}=${value}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.lang = value;
    langListeners.forEach((cb) => cb());
  }

  return (
    <div className="grid gap-2">
      <Segmented
        ariaLabel="Limbă"
        value={lang}
        onChange={handleChange}
        options={[
          { value: "ro", label: "RO" },
          { value: "en", label: "EN" },
        ]}
      />
      {lang === "en" && (
        <p className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
          English translation ships with the i18n pass — UI stays Romanian
          for now.
        </p>
      )}
    </div>
  );
}
