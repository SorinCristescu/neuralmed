import { z } from "zod";

import { isCatalogueTarget } from "@/features/forms/record-targets";
import type { FormField, FormSchema } from "@/features/forms/schema";

// Generates the *values* validator for a FormSchema (TASK-017): the runtime
// zod schema react-hook-form resolves against when a physician previews a
// form or a patient fills an intake. Distinct from schema.ts, which
// validates the form *definition*; this validates what someone typed into
// the rendered form.
//
// Value shapes by field type:
//   text/textarea/select/scale/date → string  ("" when empty)
//   number                          → string in the form ("" empty), refined
//                                     to a parseable decimal — kept as string
//                                     so units/precision survive round-trips
//   checkbox                        → boolean (required ⇒ must be checked)
//   multiselect                     → string[]
//   section                         → no value (visual only)

const REQUIRED_MSG = "Acest câmp este obligatoriu.";
// Accepts "120", "36.6", "36,6" (RO decimal comma).
const DECIMAL_PATTERN = /^-?\d+([.,]\d+)?$/;

function optionValues(field: FormField): [string, ...string[]] | null {
  const values = (field.options ?? []).map((o) => o.value);
  return values.length > 0 ? (values as [string, ...string[]]) : null;
}

/**
 * Catalogue-bound safety types store an ARRAY OF CODES, not the base type's
 * value. Resolving this here — rather than in each renderer — is what keeps
 * the validator and the component agreeing about the value shape; the audit
 * found them disagreeing precisely because safetyType was never consulted
 * anywhere outside the scribe review pane (finding S-2).
 */
const CATALOGUE_SAFETY_TYPES = new Set(["allergy"]);

function isCatalogueBound(field: FormField): boolean {
  return (
    (!!field.safetyType && CATALOGUE_SAFETY_TYPES.has(field.safetyType)) ||
    isCatalogueTarget(field)
  );
}

function fieldValueSchema(field: FormField): z.ZodType | null {
  if (isCatalogueBound(field)) {
    // Codes, or a `free:`-prefixed uncoded entry from the §4.4 hatch. Both are
    // strings; the server tells them apart by prefix and logs the uncoded ones.
    const list = z.array(z.string().min(1));
    return field.required ? list.min(1, REQUIRED_MSG) : list;
  }

  switch (field.type) {
    case "section":
      return null;
    case "checkbox":
      return field.required
        ? z.boolean().refine((v) => v === true, REQUIRED_MSG)
        : z.boolean();
    case "multiselect": {
      const values = optionValues(field);
      const item = values ? z.enum(values) : z.string();
      const list = z.array(item);
      return field.required ? list.min(1, REQUIRED_MSG) : list;
    }
    case "select":
    case "scale": {
      const values = optionValues(field);
      if (field.required) {
        // "" is the unselected sentinel; enum guards the chosen value.
        return values
          ? z.enum(values, { error: REQUIRED_MSG })
          : z.string().min(1, REQUIRED_MSG);
      }
      const chosen = values ? z.enum(values) : z.string().min(1);
      return z.union([z.literal(""), chosen]);
    }
    case "number": {
      const decimal = z
        .string()
        .trim()
        .regex(DECIMAL_PATTERN, "Introduceți un număr valid.");
      return field.required
        ? z.string().trim().min(1, REQUIRED_MSG).pipe(decimal)
        : z.union([z.literal(""), decimal]);
    }
    case "date":
    case "text":
    case "textarea": {
      const base = z.string();
      return field.required
        ? base.trim().min(1, REQUIRED_MSG)
        : base;
    }
  }
}

export function buildFormValuesSchema(schema: FormSchema) {
  const shape: Record<string, z.ZodType> = {};
  for (const field of schema.fields) {
    const value = fieldValueSchema(field);
    if (value) shape[field.key] = value;
  }
  return z.object(shape);
}

export type FormValues = z.infer<ReturnType<typeof buildFormValuesSchema>>;

// Blank initial values so react-hook-form starts fully controlled.
export function buildDefaultValues(schema: FormSchema): Record<string, unknown> {
  const defaults: Record<string, unknown> = {};
  for (const field of schema.fields) {
    if (field.type === "section") continue;
    if (isCatalogueBound(field)) {
      defaults[field.key] = [];
    } else if (field.type === "checkbox") defaults[field.key] = false;
    else if (field.type === "multiselect") defaults[field.key] = [];
    else defaults[field.key] = "";
  }
  return defaults;
}
