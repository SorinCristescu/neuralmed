import type Anthropic from "@anthropic-ai/sdk";

import type { FormField, FormSchema } from "@/features/forms/schema";

// buildExtractionTool (TASK-038, PRD § FormSchema): renders a FormSchema
// into a Claude tool whose input_schema mirrors the field types — the
// model's output is structurally valid BY CONSTRUCTION (forced tool call),
// and extract.ts only has to sanitize semantics (enums, evidence, codes).
//
// Value shapes follow src/features/forms/values.ts so drafts flow straight
// into FormRenderer: text/textarea/select/scale/date → string, number →
// decimal STRING, checkbox → boolean, multiselect → string[]. Safety
// overrides: icd10 → search terms (never codes), medication → structured
// lines awaiting per-line confirmation (FR-012/FR-013).

type JsonSchema = Record<string, unknown>;

function valueSchemaFor(field: FormField): JsonSchema {
  if (field.safetyType === "icd10") {
    return {
      type: ["array", "null"],
      items: { type: "string" },
      description:
        "Termeni de căutare ICD-10 în ROMÂNĂ (ex. \"fibrilație atrială\") — NICIODATĂ coduri.",
    };
  }
  if (field.safetyType === "medication") {
    return {
      type: ["array", "null"],
      items: {
        type: "object",
        properties: {
          drug: { type: "string", description: "denumirea medicamentului" },
          dose: { type: ["string", "null"], description: "ex. \"50 mg\"" },
          frequency: {
            type: ["string", "null"],
            description: "ex. \"de 2 ori pe zi\"",
          },
          duration: { type: ["string", "null"], description: "ex. \"30 de zile\"" },
        },
        required: ["drug", "dose", "frequency", "duration"],
      },
      description:
        "Linii de medicație structurate; fiecare va fi confirmată individual de medic.",
    };
  }

  switch (field.type) {
    case "checkbox":
      return { type: ["boolean", "null"] };
    case "number":
      return {
        type: ["string", "null"],
        description: `Număr zecimal ca text${field.unit ? `, în ${field.unit}` : ""} — fără unitate în valoare.`,
      };
    case "select":
    case "scale":
      return {
        enum: [...(field.options ?? []).map((o) => o.value), null],
        description: "Exact una dintre valorile permise, sau null.",
      };
    case "multiselect":
      return {
        type: ["array", "null"],
        items: { enum: (field.options ?? []).map((o) => o.value) },
      };
    case "date":
      return {
        type: ["string", "null"],
        description: "Dată ISO (YYYY-MM-DD).",
      };
    default:
      return { type: ["string", "null"] };
  }
}

function fieldDescription(field: FormField): string {
  const parts = [field.label];
  // The `red_flag` branch here told the extraction model that a positive
  // value "declanșează o escaladare către medic" — a claim about system
  // behaviour that was not true (audit W0-1). Describing a non-existent
  // downstream effect to the model is worse than saying nothing: it can shape
  // extraction around a consequence that never occurs. Restore in W7.
  if (field.aiInstructions) parts.push(`Instrucțiuni: ${field.aiInstructions}`);
  return parts.join(" — ");
}

export const EXTRACTION_TOOL_NAME = "complete_clinical_note";

export function buildExtractionTool(schema: FormSchema): Anthropic.Tool {
  const properties: Record<string, JsonSchema> = {};
  const required: string[] = [];

  for (const field of schema.fields) {
    if (field.type === "section") continue;
    properties[field.key] = {
      type: "object",
      description: fieldDescription(field),
      properties: {
        value: valueSchemaFor(field),
        confidence: { type: "number", minimum: 0, maximum: 1 },
        evidence: {
          type: ["string", "null"],
          description: "Citat VERBATIM din transcriere care susține valoarea.",
        },
      },
      required: ["value", "confidence", "evidence"],
    };
    required.push(field.key);
  }

  return {
    name: EXTRACTION_TOOL_NAME,
    description: `Completează câmpurile notei clinice „${schema.title}" pe baza transcrierii.`,
    input_schema: {
      type: "object" as const,
      properties: {
        fields: {
          type: "object",
          properties,
          required,
        },
      },
      required: ["fields"],
    },
  };
}
