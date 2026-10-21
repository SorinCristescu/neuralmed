// Form field constants shared by the builder (client) and the FormSchema
// validator (schema.ts). Deliberately zod-free: importing a constant must not
// pull the validation library into the browser bundle (TASK-080).

// snake_case, starts with a letter; stable across versions once published.
export const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]*$/;

export const FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "scale",
  "checkbox",
  "select",
  "multiselect",
  "date",
  "section",
] as const;

// A field carrying one of these has behaviour attached to the TYPE, resolved
// per surface by src/features/forms/safety-types.ts. Adding a value here does
// NOT make it renderable — a type with no policy renders as explicitly refused
// rather than silently degrading to its base input (audit S-2).
//
// `red_flag` is retained so stored schemas that already carry it keep
// validating, but it has no policy and is no longer offered in the builder:
// the escalation it promised was never implemented (audit W0-1, restored in W7).
export const SAFETY_TYPES = ["icd10", "medication", "allergy", "red_flag"] as const;
