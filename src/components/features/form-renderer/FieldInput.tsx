"use client";

import * as React from "react";
import { useController, type Control } from "react-hook-form";
import { Check } from "lucide-react";

import {
  recordTargetNotice,
  recordTargetSpec,
} from "@/features/forms/record-targets";
import type { FormField } from "@/features/forms/schema";
import { safetyRenderingFor, type FormSurface } from "@/features/forms/safety-types";
import { NMField, NMInput, NMTextarea } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { TerminologyPicker } from "@/components/features/form-renderer/TerminologyPicker";
import { cn } from "@/lib/utils";

// Renders ONE FormField (TASK-017) on the NM primitives, wired into
// react-hook-form via useController. Shared by the builder preview, the
// patient intake page, and the manual note editor.
//
// ⚠️ SAFETY TYPES ARE RESOLVED HERE, not ignored (audit W2 / finding S-2).
// This file used to render `safetyType: "medication"` as a plain textarea and
// say nothing — so the same field was a hard-gated per-line confirmation flow
// in the scribe review pane and free text in the patient intake, which is the
// surface where it matters most. Every safety-typed field now goes through
// safetyRenderingFor(), which returns a catalogue picker, an explicitly marked
// declaration, or a refusal. It never silently returns the base input.

type Props = {
  field: FormField;
  control: Control<Record<string, unknown>>;
  idPrefix?: string;
  disabled?: boolean;
  /**
   * Which trust boundary this render is on. Safety types behave differently
   * per surface — a patient may declare a medication but must never code a
   * diagnosis. Defaults to the stricter surface, so a caller that forgets to
   * pass it gets the patient policy rather than the physician one.
   */
  surface?: FormSurface;
  practiceId?: string;
};

/** A safety type with no implementation on this surface. Refused, not degraded. */
function UnsupportedField({ label, reason }: { label: string; reason: string }) {
  return (
    <NMField label={label} error={null}>
      <p
        role="note"
        className="border border-dashed border-border px-3 py-2 font-mono text-[11px] leading-snug text-muted-foreground"
      >
        {reason}
      </p>
    </NMField>
  );
}

const checkboxBox =
  "flex size-5 shrink-0 items-center justify-center border border-border bg-card transition-colors duration-150 ease-out peer-focus-visible:outline peer-focus-visible:outline-1 peer-focus-visible:outline-ring";

function CheckRow({
  id,
  label,
  checked,
  disabled,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  /** Marks the field touched, so its error can show before any submit. */
  onBlur?: () => void;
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
        onBlur={onBlur}
      />
      <span aria-hidden className={cn(checkboxBox, checked && "border-primary bg-primary")}>
        {checked && <Check className="size-3.5 text-primary-foreground" />}
      </span>
      {label}
    </label>
  );
}

export function FieldInput({
  field,
  control,
  idPrefix = "form",
  disabled,
  // Default to the STRICTER surface: a caller that forgets to say where it is
  // rendering gets the patient policy, not the physician one. Failing closed
  // is the only safe default for a policy about trust boundaries.
  surface = "patient",
  practiceId,
}: Props) {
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

  // ── Safety types resolve BEFORE the base-type switch ─────────────────────
  // Order matters: falling through to the switch is exactly the silent
  // downgrade this block exists to prevent.
  const safety = safetyRenderingFor(field, surface);

  if (safety?.kind === "unsupported") {
    return <UnsupportedField label={label} reason={safety.reason} />;
  }

  if (safety?.kind === "catalogue") {
    const codes = Array.isArray(rhf.value) ? (rhf.value as string[]) : [];
    return (
      <NMField label={label} htmlFor={id} error={errorMessage}>
        <TerminologyPicker
          id={id}
          terminology={safety.catalogue}
          surface={surface}
          value={codes}
          onChange={rhf.onChange}
          onBlur={rhf.onBlur}
          disabled={disabled}
          practiceId={practiceId}
        />
      </NMField>
    );
  }

  // Record-bound fields (record-targets.ts): a catalogue target is the same
  // controlled-list picker allergies use; the others keep their base input.
  // Either way the person filling it is told the answer reaches the record
  // only through the physician.
  if (field.recordTarget) {
    const spec = recordTargetSpec(field.recordTarget);
    const notice = (
      <p className="mt-1 font-mono text-[11px] leading-snug text-muted-foreground">
        {recordTargetNotice(field.recordTarget)}
      </p>
    );
    if (spec.shape === "catalogue") {
      const codes = Array.isArray(rhf.value) ? (rhf.value as string[]) : [];
      return (
        <div>
          <NMField label={label} htmlFor={id} error={errorMessage}>
            <TerminologyPicker
              id={id}
              terminology={spec.terminology}
              surface={surface}
              value={codes}
              onChange={rhf.onChange}
              onBlur={rhf.onBlur}
              disabled={disabled}
              practiceId={practiceId}
            />
          </NMField>
          {notice}
        </div>
      );
    }
    return (
      <div>
        <BaseInput
          field={field}
          rhf={rhf}
          id={id}
          label={label}
          errorMessage={errorMessage}
          disabled={disabled}
        />
        {notice}
      </div>
    );
  }

  // `declared` falls through to the base input — but never silently. The
  // notice is the whole point: the user is told the value is not catalogue-
  // bound, where previously the input looked identical to a bound one.
  const declaredNotice =
    safety?.kind === "declared" ? (
      <p className="mt-1 font-mono text-[11px] leading-snug text-muted-foreground">
        {safety.notice}
      </p>
    ) : null;

  if (declaredNotice) {
    return (
      <div>
        <BaseInput
          field={field}
          rhf={rhf}
          id={id}
          label={label}
          errorMessage={errorMessage}
          disabled={disabled}
        />
        {declaredNotice}
      </div>
    );
  }

  return (
    <BaseInput
      field={field}
      rhf={rhf}
      id={id}
      label={label}
      errorMessage={errorMessage}
      disabled={disabled}
    />
  );
}

/** The plain, non-safety rendering: one input per base field type. */
function BaseInput({
  field,
  rhf,
  id,
  label,
  errorMessage,
  disabled,
}: {
  field: FormField;
  rhf: ReturnType<typeof useController>["field"];
  id: string;
  label: string;
  errorMessage: string | null;
  disabled?: boolean;
}) {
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
            onBlur={rhf.onBlur}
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
