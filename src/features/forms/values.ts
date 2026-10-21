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

/**
 * Is this field shown for these answers? A field with `showWhen` is shown only
 * when the field it depends on holds one of the listed values, and that field
 * is itself shown (conditions chain). Client-safe: the renderer, the validator
 * and the server all ask this one function.
 */
export function isFieldVisible(
  schema: FormSchema,
  field: FormField,
  values: Record<string, unknown>,
  depth = 0,
): boolean {
  const when = field.showWhen;
  if (!when) return true;
  if (depth > schema.fields.length) return false;
  const source = schema.fields.find((f) => f.key === when.key);
  if (!source || !isFieldVisible(schema, source, values, depth + 1)) return false;
  const v = values[when.key];
  if (Array.isArray(v)) return v.some((x) => when.equals.includes(String(x)));
  return when.equals.includes(String(v ?? ""));
}

/** The answers without the ones to fields that are hidden: they are not stored. */
export function stripHiddenValues(
  schema: FormSchema,
  values: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of schema.fields) {
    if (!(field.key in values)) continue;
    if (isFieldVisible(schema, field, values)) out[field.key] = values[field.key];
  }
  return out;
}

export function buildFormValuesSchema(schema: FormSchema) {
  const shape: Record<string, z.ZodType> = {};
  const conditional: { field: FormField; strict: z.ZodType }[] = [];
  for (const field of schema.fields) {
    const value = fieldValueSchema(field);
    if (!value) continue;
    if (field.showWhen && field.required) {
      // Lenient in the shape; enforced below only when the field is shown.
      const lenient = fieldValueSchema({ ...field, required: false });
      shape[field.key] = (lenient ?? value).optional();
      conditional.push({ field, strict: value });
    } else {
      shape[field.key] = field.showWhen ? value.optional() : value;
    }
  }
  const object = z.object(shape);
  if (conditional.length === 0) return object;
  return object.superRefine((values, ctx) => {
    for (const { field, strict } of conditional) {
      if (!isFieldVisible(schema, field, values as Record<string, unknown>)) continue;
      const result = strict.safeParse((values as Record<string, unknown>)[field.key]);
      if (!result.success) {
        ctx.addIssue({ code: "custom", path: [field.key], message: result.error.issues[0]?.message ?? REQUIRED_MSG });
      }
    }
  });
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
