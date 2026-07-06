"use client";

import * as React from "react";
import { useController, type Control } from "react-hook-form";
import { Check } from "lucide-react";

import type { FormField } from "@/features/forms/schema";
import { NMField, NMInput, NMTextarea } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { cn } from "@/lib/utils";

// Renders ONE FormField (TASK-017) on the NM primitives, wired into
// react-hook-form via useController. Shared by the builder preview, the
// patient intake page, and the manual note editor — the safety behaviors
// (icd10 nomenclature autocomplete, per-line medication confirm) layer on
// top in later phases; here they render as their base input type.

type Props = {
  field: FormField;
  control: Control<Record<string, unknown>>;
  idPrefix?: string;
  disabled?: boolean;
};

const checkboxBox =
  "flex size-5 shrink-0 items-center justify-center border border-border bg-card transition-colors duration-150 ease-out peer-focus-visible:outline peer-focus-visible:outline-1 peer-focus-visible:outline-ring";

function CheckRow({
  id,
  label,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label
      htmlFor={id}
      className={cn(
        "flex cursor-pointer items-center gap-3 font-mono text-sm tracking-[0.04em] text-foreground",
        disabled && "cursor-default opacity-50",
      )}
    >
      <input
        id={id}
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span aria-hidden className={cn(checkboxBox, checked && "border-primary bg-primary")}>
        {checked && <Check className="size-3.5 text-primary-foreground" />}
      </span>
      {label}
    </label>
  );
}

export function FieldInput({ field, control, idPrefix = "form", disabled }: Props) {
  const id = `${idPrefix}-${field.key}`;
  const {
    field: rhf,
    fieldState: { error },
  } = useController({ name: field.key, control });
  const errorMessage = error?.message ?? null;
  const label = field.required ? `${field.label} *` : field.label;

  if (field.type === "section") {
    // Sections carry no value — render the DS block heading.
    return (
      <h3 className="border-t border-border-muted pt-5 font-sans text-lg font-semibold tracking-tight first:border-t-0 first:pt-0">
        {field.label}
      </h3>
    );
  }

  switch (field.type) {
    case "text":
      return (
        <NMField label={label} htmlFor={id} error={errorMessage}>
          <NMInput
            id={id}
            value={(rhf.value as string) ?? ""}
            onChange={rhf.onChange}
            onBlur={rhf.onBlur}
            disabled={disabled}
          />
        </NMField>
      );

    case "textarea":
      return (
        <NMField label={label} htmlFor={id} error={errorMessage}>
          <NMTextarea
            id={id}
            value={(rhf.value as string) ?? ""}
            onChange={rhf.onChange}
            onBlur={rhf.onBlur}
            disabled={disabled}
          />
        </NMField>
      );

    case "number":
      return (
        <NMField label={label} htmlFor={id} error={errorMessage}>
          <div className="flex items-center gap-2">
            <NMInput
              id={id}
              inputMode="decimal"
              className="max-w-40"
              value={(rhf.value as string) ?? ""}
              onChange={rhf.onChange}
              onBlur={rhf.onBlur}
              disabled={disabled}
            />
            {field.unit && (
              <span className="font-mono text-sm text-muted-foreground">
                {field.unit}
              </span>
            )}
          </div>
        </NMField>
      );

    case "date":
      return (
        <NMField label={label} htmlFor={id} error={errorMessage}>
          <NMInput
            id={id}
            type="date"
            className="max-w-52"
            value={(rhf.value as string) ?? ""}
            onChange={rhf.onChange}
            onBlur={rhf.onBlur}
            disabled={disabled}
          />
        </NMField>
      );

    case "checkbox":
      return (
        <NMField htmlFor={id} error={errorMessage}>
          <CheckRow
            id={id}
            label={label}
            checked={Boolean(rhf.value)}
            disabled={disabled}
            onChange={rhf.onChange}
          />
        </NMField>
      );

    case "select":
      return (
        <NMField label={label} htmlFor={id} error={errorMessage}>
          <NMSelect
            value={(rhf.value as string) || undefined}
            onValueChange={rhf.onChange}
            disabled={disabled}
          >
            <NMSelectTrigger id={id} aria-label={field.label}>
              <NMSelectValue placeholder="Alegeți…" />
            </NMSelectTrigger>
            <NMSelectContent>
              {(field.options ?? []).map((o) => (
                <NMSelectItem key={o.value} value={o.value}>
                  {o.label}
                </NMSelectItem>
              ))}
            </NMSelectContent>
          </NMSelect>
        </NMField>
      );

    case "scale":
      // Segmented one-of row (pain scales, ratings) — DS Segmented styling.
      return (
        <NMField label={label} error={errorMessage}>
          <div
            role="radiogroup"
            aria-label={field.label}
            className="inline-flex w-fit flex-wrap border border-border"
          >
            {(field.options ?? []).map((o) => {
              const selected = rhf.value === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  disabled={disabled}
                  onClick={() => rhf.onChange(o.value)}
                  className={cn(
                    "px-3.5 py-2 font-mono text-xs font-medium uppercase tracking-[0.04em] transition-colors duration-150 ease-out outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring disabled:cursor-default disabled:opacity-50",
                    selected
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-foreground hover:bg-surface-card",
                  )}
                >
                  {o.label}
                </button>
              );
            })}
          </div>
        </NMField>
      );

    case "multiselect": {
      const values = Array.isArray(rhf.value) ? (rhf.value as string[]) : [];
      return (
        <NMField label={label} error={errorMessage}>
          <div className="grid gap-2">
            {(field.options ?? []).map((o) => (
              <CheckRow
                key={o.value}
                id={`${id}-${o.value}`}
                label={o.label}
                disabled={disabled}
                checked={values.includes(o.value)}
                onChange={(checked) =>
                  rhf.onChange(
                    checked
                      ? [...values, o.value]
                      : values.filter((v) => v !== o.value),
                  )
                }
              />
            ))}
          </div>
        </NMField>
      );
    }
  }
}
