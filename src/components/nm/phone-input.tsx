"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import { formatRoPhone } from "@/features/platform/demoSchema";

// NeuralMed RO phone field — flat NM wrapper with a 🇷🇴 prefix; the value is
// masked as-you-type to "0722 123 456". No dependency: formatting is a pure
// string transform (see formatRoPhone). Validation lives in the form schema.
export function NMPhoneInput({
  id,
  value,
  onChange,
  onBlur,
  disabled,
  "aria-invalid": ariaInvalid,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  disabled?: boolean;
  "aria-invalid"?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex items-center rounded-none border border-border bg-card transition-colors duration-150 ease-out focus-within:border-primary",
        ariaInvalid && "border-destructive",
        disabled && "bg-surface-card",
      )}
    >
      <span className="flex select-none items-center border-r border-border px-3 py-3 font-mono text-sm text-muted-foreground">
        🇷🇴
      </span>
      <input
        id={id}
        type="tel"
        inputMode="numeric"
        autoComplete="tel"
        value={value}
        onChange={(e) => onChange(formatRoPhone(e.target.value))}
        onBlur={onBlur}
        disabled={disabled}
        aria-invalid={ariaInvalid}
        placeholder="0722 123 456"
        className="w-full bg-transparent px-3 py-3 font-mono text-sm tracking-[0.04em] text-foreground outline-none placeholder:text-faint disabled:cursor-default disabled:text-muted-foreground"
      />
    </div>
  );
}
