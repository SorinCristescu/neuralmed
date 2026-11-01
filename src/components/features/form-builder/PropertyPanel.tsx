"use client";

import * as React from "react";
import { Lock, Plus, Trash2 } from "lucide-react";

import { suggestKey, uniqueKey } from "@/features/forms/builder";
import { FIELD_KEY_PATTERN } from "@/features/forms/field-constants";
import type { FormField } from "@/features/forms/schema";
import {
  isCatalogueTarget,
  recordTargetLabel,
  targetsForType,
  type RecordTarget,
} from "@/features/forms/record-targets";
import { IMPLEMENTED_SAFETY_TYPES } from "@/features/forms/safety-types";
import { NMButton } from "@/components/nm/button";
import { NMField, NMInput, NMLabel, NMTextarea } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";

// Field property editor (TASK-019). Editing the label re-suggests the key
// until the key is either frozen (field existed in a published version —
// stable across versions per the FormSchema contract) or manually edited.

const OPTION_TYPES = new Set<FormField["type"]>(["select", "multiselect", "scale"]);

// Only safety types with a registry policy are offered — the registry is what
// makes a type mean something at render time (W2). "Semnal de alarmă"
// (`red_flag`) has no policy and is therefore absent until W7 gives it the
// escalation routing the builder used to promise (audit W0-1). The value still
// validates, so any schema already carrying it keeps working.
const SAFETY_LABELS: Record<string, string> = {
  icd10: "Diagnostic ICD-10",
  medication: "Medicație",
  allergy: "Alergii (listă controlată)",
};

const SAFETY_OPTIONS = [
  { value: "none", label: "Fără reguli speciale" },
  ...IMPLEMENTED_SAFETY_TYPES.map((value) => ({
    value,
    label: SAFETY_LABELS[value] ?? value,
  })),
] as const;

export function PropertyPanel({
  field,
  otherKeys,
  keyFrozen,
  issues,
  onChange,
}: {
  field: FormField;
  otherKeys: ReadonlySet<string>;
  keyFrozen: boolean;
  issues: string[];
  onChange: (next: FormField) => void;
}) {
  // Manual key edits stop the auto-suggestion for this field. The shell
  // remounts this panel per selection (nonce key), which resets both flags.
  const [keyTouched, setKeyTouched] = React.useState(false);
  // FR-005: vetted legal wording (consent cores) unlocks only after an
  // explicit acknowledgment, once per selection.
  const [legalAcknowledged, setLegalAcknowledged] = React.useState(false);
  const legalLocked = Boolean(field.legalCore) && !legalAcknowledged;

  const keyValid = FIELD_KEY_PATTERN.test(field.key);
  const keyTaken = otherKeys.has(field.key);

  function handleLabelChange(label: string) {
    if (keyFrozen || keyTouched) {
      onChange({ ...field, label });
      return;
    }
    const suggested = uniqueKey(suggestKey(label || "camp"), otherKeys);
    onChange({ ...field, label, key: suggested });
  }

  function updateOption(index: number, patch: Partial<{ value: string; label: string }>) {
    const options = [...(field.options ?? [])];
    options[index] = { ...options[index], ...patch };
    onChange({ ...field, options });
  }

  return (
    <div className="grid content-start gap-4">
      {issues.length > 0 && (
        <ul className="grid gap-1 border border-destructive bg-danger-soft p-3">
          {issues.map((message) => (
            <li
              key={message}
              className="font-mono text-xs uppercase tracking-[0.04em] text-foreground"
            >
              {message}
            </li>
          ))}
        </ul>
      )}

      {field.legalCore && (
        <div className="grid gap-2 border border-primary/40 bg-primary-soft p-3">
          <p className="flex items-start gap-1.5 font-mono text-[11px] leading-snug text-foreground">
            <Lock aria-hidden className="mt-0.5 size-3 shrink-0 text-primary" />
            Text juridic verificat (șablon revizuit). Modificarea formulării vă
            transferă responsabilitatea conținutului juridic.
          </p>
          {legalLocked && (
            <div>
              <NMButton
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setLegalAcknowledged(true)}
                hint="Textul devine editabil; răspunderea pentru conținutul juridic trece la dumneavoastră"
              >
                Înțeleg — modific textul juridic
              </NMButton>
            </div>
          )}
        </div>
      )}

      <NMField label="Etichetă" htmlFor="prop-label">
        <NMInput
          id="prop-label"
          value={field.label}
          disabled={legalLocked}
          onChange={(e) => handleLabelChange(e.target.value)}
        />
      </NMField>

      <NMField
        label="Cheie (extragere AI)"
        htmlFor="prop-key"
        hint={
          keyFrozen
            ? "Publicată — cheia rămâne stabilă între versiuni."
            : "snake_case; se propune automat din etichetă."
        }
        error={
          !keyValid
            ? "Doar litere mici, cifre și _, începând cu o literă."
            : keyTaken
              ? "Cheia este deja folosită de alt câmp."
              : null
        }
      >
        <NMInput
          id="prop-key"
          value={field.key}
          disabled={keyFrozen}
          onChange={(e) => {
            setKeyTouched(true);
            onChange({ ...field, key: e.target.value });
          }}
        />
      </NMField>

      {field.type !== "section" && (
        <label className="flex w-fit cursor-pointer items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground">
          <input
            type="checkbox"
            checked={field.required}
            onChange={(e) => onChange({ ...field, required: e.target.checked })}
            className="size-4 accent-primary"
          />
          Obligatoriu
        </label>
      )}

      {field.type === "number" && (
        <NMField label="Unitate de măsură" htmlFor="prop-unit" hint="ex. mmHg, bpm">
          <NMInput
            id="prop-unit"
            value={field.unit ?? ""}
            className="max-w-40"
            onChange={(e) =>
              onChange({
                ...field,
                unit: e.target.value.trim() ? e.target.value : undefined,
              })
            }
          />
        </NMField>
      )}

      {OPTION_TYPES.has(field.type) && !isCatalogueTarget(field) && (
        <div className="grid gap-2">
          <NMLabel>Opțiuni</NMLabel>
          {(field.options ?? []).map((option, i) => (
            <div key={i} className="flex items-center gap-2">
              <NMInput
                aria-label={`Valoare opțiune ${i + 1}`}
                value={option.value}
                placeholder="valoare"
                className="max-w-36"
                onChange={(e) => updateOption(i, { value: e.target.value })}
              />
              <NMInput
                aria-label={`Etichetă opțiune ${i + 1}`}
                value={option.label}
                placeholder="Etichetă"
                onChange={(e) => updateOption(i, { label: e.target.value })}
              />
              <Hint text="Șterge opțiunea" side="left">
                <button
                  type="button"
                  aria-label={`Șterge opțiunea ${i + 1}`}
                  onClick={() =>
                    onChange({
                      ...field,
                      options: (field.options ?? []).filter((_, j) => j !== i),
                    })
                  }
                  className="shrink-0 text-muted-foreground transition-colors duration-150 ease-out hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </button>
              </Hint>
            </div>
          ))}
          <div>
            <NMButton
              type="button"
              variant="ghost"
              size="sm"
              onClick={() =>
                onChange({
                  ...field,
                  options: [
                    ...(field.options ?? []),
                    {
                      value: `optiunea_${(field.options?.length ?? 0) + 1}`,
                      label: `Opțiunea ${(field.options?.length ?? 0) + 1}`,
                    },
                  ],
                })
              }
              hint="O variantă nouă de răspuns; îi schimbați apoi eticheta"
            >
              <Plus aria-hidden /> Adaugă opțiune
            </NMButton>
          </div>
        </div>
      )}

      {field.type !== "section" && (
        <>
          <NMField
            label="Instrucțiuni pentru AI"
            htmlFor="prop-ai"
            hint='Ghidaj de extragere, ex. "doar dacă este menționat explicit".'
          >
            <NMTextarea
              id="prop-ai"
              value={field.aiInstructions ?? ""}
              className="min-h-16"
              onChange={(e) =>
                onChange({
                  ...field,
                  aiInstructions: e.target.value.trim() ? e.target.value : undefined,
                })
              }
            />
          </NMField>

          <div className="grid gap-2">
            <NMLabel htmlFor="prop-safety">
              <span className="inline-flex items-center gap-1.5">
                <Lock aria-hidden className="size-3" /> Regulă de siguranță
              </span>
            </NMLabel>
            <NMSelect
              value={field.safetyType ?? "none"}
              onValueChange={(value) =>
                onChange({
                  ...field,
                  safetyType:
                    value === "none"
                      ? undefined
                      : (value as NonNullable<FormField["safetyType"]>),
                })
              }
            >
              <NMSelectTrigger id="prop-safety" aria-label="Regulă de siguranță">
                <NMSelectValue />
              </NMSelectTrigger>
              <NMSelectContent>
                {SAFETY_OPTIONS.map((o) => (
                  <NMSelectItem key={o.value} value={o.value}>
                    {o.label}
                  </NMSelectItem>
                ))}
              </NMSelectContent>
            </NMSelect>
          </div>

          {targetsForType(field.type).length > 0 && !field.safetyType && (
            <div className="grid gap-2">
              <NMLabel htmlFor="prop-record">Se salvează în Fișa medicală</NMLabel>
              <NMSelect
                value={field.recordTarget ?? "none"}
                onValueChange={(value) => {
                  const recordTarget =
                    value === "none" ? undefined : (value as RecordTarget);
                  const next: FormField = { ...field, recordTarget };
                  // A list-bound field takes its options from the nomenclator.
                  if (recordTarget && isCatalogueTarget(next)) delete next.options;
                  if (!recordTarget && field.type === "multiselect" && !next.options) {
                    next.options = [{ value: "optiunea_1", label: "Opțiunea 1" }];
                  }
                  onChange(next);
                }}
              >
                <NMSelectTrigger id="prop-record" aria-label="Se salvează în Fișa medicală">
                  <NMSelectValue />
                </NMSelectTrigger>
                <NMSelectContent>
                  <NMSelectItem value="none">Nu (rămâne doar în formular)</NMSelectItem>
                  {targetsForType(field.type).map((t) => (
                    <NMSelectItem key={t} value={t}>
                      {recordTargetLabel(t)}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
              <p className="text-xs text-muted-foreground">
                Răspunsul pacientului ajunge în fișă ca declarație, pe care medicul o
                confirmă.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}
