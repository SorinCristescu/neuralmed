import { z } from "zod";

import { DOCUMENT_KINDS } from "@/features/documents/kinds";
import {
  RECORD_TARGETS,
  recordTargetLabel,
  recordTargetSpec,
  typesForTarget,
} from "@/features/forms/record-targets";

// FormSchema — the JSONB extraction contract (PRD § FormSchema). This Zod
// schema is the single validation gate: the builder validates on publish,
// the AI form-drafting job validates Claude's output against it, and the
// renderer trusts anything that passed it. SQL stores it opaquely (jsonb);
// nothing below the app layer re-checks shape.

// The plain constants live in field-constants.ts so client components can use
// them without bundling zod (TASK-080); re-exported here for existing imports.
import { FIELD_KEY_PATTERN, FIELD_TYPES, SAFETY_TYPES } from "@/features/forms/field-constants";
export { FIELD_KEY_PATTERN, FIELD_TYPES, SAFETY_TYPES };

// Field types whose UI/extraction need an options list.
const OPTION_TYPES = new Set(["select", "multiselect", "scale"]);

export const formFieldSchema = z
  .object({
    key: z
      .string()
      .regex(
        FIELD_KEY_PATTERN,
        "Cheia trebuie să fie snake_case și să înceapă cu o literă (ex. tensiune_arteriala).",
      )
      .max(64),
    label: z.string().trim().min(1, "Eticheta nu poate fi goală.").max(200),
    type: z.enum(FIELD_TYPES),
    required: z.boolean(),
    options: z
      .array(
        z.object({
          value: z.string().trim().min(1).max(120),
          label: z.string().trim().min(1).max(200),
        }),
      )
      .min(1)
      .optional(),
    unit: z.string().trim().min(1).max(20).optional(), // number fields: 'mmHg', 'bpm'
    aiInstructions: z.string().trim().max(500).optional(),
    safetyType: z.enum(SAFETY_TYPES).optional(),
    // FR-005: vetted legal core (consent templates). Marked fields carry
    // reviewed legal wording — the builder demands an explicit acknowledged
    // warning before altering them. Optional extension over PRD § FormSchema.
    legalCore: z.boolean().optional(),
    // Which part of the Fișa medicală a patient's answer feeds (see
    // record-targets.ts). Projected as a declaration, never confirmed record.
    recordTarget: z.enum(RECORD_TARGETS).optional(),
    // Shown (and required, if `required`) only when an EARLIER field holds one
    // of these values: «Casa de asigurări» only when «Sunteți asigurat?» = da.
    // A hidden field is never required and its value is dropped (values.ts).
    showWhen: z
      .object({
        key: z.string().regex(FIELD_KEY_PATTERN).max(64),
        equals: z.array(z.string().trim().min(1).max(120)).min(1),
      })
      .optional(),
  })
  .superRefine((field, ctx) => {
    // A catalogue-bound safety type draws its options from the controlled
    // terminology at render time, so it neither needs nor accepts a static
    // list — the whole point is that the practice cannot author the allowed
    // values for a safety field.
    const catalogueBound =
      field.safetyType === "allergy" ||
      (!!field.recordTarget &&
        recordTargetSpec(field.recordTarget).shape === "catalogue");
    if (field.recordTarget) {
      if (!typesForTarget(field.recordTarget).includes(field.type)) {
        ctx.addIssue({
          code: "custom",
          path: ["recordTarget"],
          message: `„${recordTargetLabel(field.recordTarget)}” nu se poate lega de un câmp de tip „${field.type}”.`,
        });
      }
      if (field.safetyType) {
        ctx.addIssue({
          code: "custom",
          path: ["recordTarget"],
          message: "Un câmp cu regulă de siguranță nu se poate lega și de fișa medicală.",
        });
      }
      if (catalogueBound && field.options) {
        ctx.addIssue({
          code: "custom",
          path: ["options"],
          message: "Lista de opțiuni vine din nomenclator — nu se poate edita.",
        });
      }
    }
    if (OPTION_TYPES.has(field.type) && !field.options && !catalogueBound) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: `Câmpurile de tip „${field.type}” au nevoie de o listă de opțiuni.`,
      });
    }
    if (!OPTION_TYPES.has(field.type) && field.options) {
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: `Câmpurile de tip „${field.type}” nu acceptă opțiuni.`,
      });
    }
    if (field.unit && field.type !== "number") {
      ctx.addIssue({
        code: "custom",
        path: ["unit"],
        message: "Unitatea de măsură există doar pentru câmpuri numerice.",
      });
    }
    if (field.type === "section" && field.required) {
      ctx.addIssue({
        code: "custom",
        path: ["required"],
        message: "O secțiune este doar un titlu — nu poate fi obligatorie.",
      });
    }
  });

export const formSchema = z
  .object({
    title: z.string().trim().min(1, "Titlul formularului este obligatoriu.").max(160),
    locale: z.literal("ro"),
    // medical_document templates only (0080): which catalogue document this
    // form produces — the issue flow resolves a document kind to the form
    // through it, and the PDF takes its title from the catalogue entry.
    documentKind: z.enum(DOCUMENT_KINDS).optional(),
    fields: z.array(formFieldSchema).min(1, "Formularul are nevoie de cel puțin un câmp."),
  })
  .superRefine((schema, ctx) => {
    const seen = new Set<string>();
    schema.fields.forEach((field, i) => {
      if (seen.has(field.key)) {
        ctx.addIssue({
          code: "custom",
          path: ["fields", i, "key"],
          message: `Cheia „${field.key}” se repetă — cheile trebuie să fie unice.`,
        });
      }
      // A condition reads a field the patient answers BEFORE this one.
      if (field.showWhen) {
        const source = schema.fields.slice(0, i).find((f) => f.key === field.showWhen?.key);
        if (!source || source.type === "section") {
          ctx.addIssue({
            code: "custom",
            path: ["fields", i, "showWhen"],
            message: `Condiția trebuie să depindă de un câmp de mai sus (cheia „${field.showWhen.key}”).`,
          });
        }
      }
      seen.add(field.key);
    });
  });

export type FormField = z.infer<typeof formFieldSchema>;
export type FormSchema = z.infer<typeof formSchema>;

// Validation entry point for publish / AI-draft ingestion. Returns the parsed
// (trimmed) schema — store THIS, not the raw input.
export function parseFormSchema(input: unknown) {
  return formSchema.safeParse(input);
}

// Autosave gate (saveDraft): a half-built form is legitimate — empty labels,
// missing options, no fields yet. Only the envelope must hold so the JSONB
// column never stores junk; full validation happens at publish.
export const draftShapeSchema = z.object({
  title: z.string().max(160),
  locale: z.literal("ro"),
  // Kept through draft saves — z.object would otherwise strip it, and a
  // document form would lose which document it produces on the first edit.
  documentKind: z.enum(DOCUMENT_KINDS).optional(),
  fields: z.array(z.record(z.string(), z.unknown())),
});

export type FormSchemaIssue = { path: string; message: string };

// Zod issues → serializable, dot-path form for the builder's inline errors
// (server actions can only return plain data).
export function toFormSchemaIssues(error: z.ZodError): FormSchemaIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.join("."),
    message: issue.message,
  }));
}

export type PublishValidation =
  | { ok: true; schema: FormSchema }
  | { ok: false; issues: FormSchemaIssue[] };

export function validateForPublish(input: unknown): PublishValidation {
  const result = parseFormSchema(input);
  if (result.success) return { ok: true, schema: result.data };
  return { ok: false, issues: toFormSchemaIssues(result.error) };
}
