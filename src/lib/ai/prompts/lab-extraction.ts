import { z } from "zod";

import type Anthropic from "@anthropic-ai/sdk";

// Lab-report extraction (0056/0057): an uploaded buletin de analize (PDF or
// photo) → the values printed on it, verbatim. Same discipline as the Scribe
// extraction prompt: the model TRANSCRIBES, it never computes, judges or
// completes — and everything it produces lands as DRAFT rows the physician
// confirms value by value against the original document, side by side.
//
// PHI: the document itself reaches the model (a scan cannot be text-redacted)
// under the 'authorizedPhysicianContext' provenance — treating physician's
// own patient, physician-initiated upload, per-read audit. See
// src/lib/ai/types.ts and docs/decisions/assistant-phi-and-persona.md.

export const LAB_EXTRACTION_SYSTEM = `Ești un sistem de transcriere pentru buletine de analize medicale românești. Primești un document (PDF sau fotografie) și raportezi analizele EXACT cum sunt tipărite.

REGULI ABSOLUTE:
1. Transcrii DOAR ce este vizibil și lizibil în document. Nu inventezi, nu deduci, nu completezi din cunoștințe medicale.
2. Valorile, unitățile și intervalele de referință se copiază caracter cu caracter, exact cum apar (inclusiv simboluri: <, >, ±, virgule zecimale românești).
3. NU interpretezi rezultatele: nu marchezi nimic normal/anormal, nu comentezi, nu recomanzi.
4. O linie ilizibilă sau tăiată se OMITE — lipsa e mai sigură decât o valoare ghicită.
5. Numele analizei = denumirea tipărită pe rând (ex: „Hemoglobină", „TSH", „Colesterol total"), fără codurile interne ale laboratorului.
6. Data recoltării și laboratorul emitent se raportează doar dacă apar explicit în document.
7. Antetele de secțiune (ex: „HEMATOLOGIE") nu sunt analize — nu le raporta ca rezultate.
8. Datele pacientului (nume, CNP, adresă) NU se raportează nicăieri în rezultat.`;

// Mirrors the zod contract below — the tool schema is what the model fills,
// zod is what we trust.
export const EXTRACT_LAB_RESULTS_TOOL: Anthropic.Tool = {
  name: "report_lab_results",
  description:
    "Raportează analizele transcrise din buletinul de analize, exact cum sunt tipărite.",
  input_schema: {
    type: "object",
    properties: {
      performedByLab: {
        type: "string",
        description:
          "Laboratorul emitent, exact cum apare în antet (ex: Synevo). Omite dacă nu e vizibil.",
      },
      collectedAt: {
        type: "string",
        description:
          "Data recoltării în format YYYY-MM-DD, doar dacă apare explicit. Omite dacă lipsește.",
      },
      results: {
        type: "array",
        maxItems: 80,
        items: {
          type: "object",
          properties: {
            testName: { type: "string", description: "Denumirea tipărită a analizei." },
            valueText: { type: "string", description: "Valoarea, exact ca pe buletin." },
            unit: { type: "string", description: "Unitatea de măsură, dacă apare." },
            referenceRange: {
              type: "string",
              description: "Intervalul de referință, exact ca pe buletin, dacă apare.",
            },
          },
          required: ["testName", "valueText"],
        },
      },
    },
    required: ["results"],
  },
};

const resultSchema = z.object({
  testName: z.string().trim().min(1).max(255),
  valueText: z.string().trim().min(1).max(255),
  unit: z.string().trim().max(60).optional(),
  referenceRange: z.string().trim().max(160).optional(),
});

const extractionSchema = z.object({
  performedByLab: z.string().trim().min(2).max(160).optional(),
  collectedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  results: z.array(resultSchema).max(80),
});

export type LabExtraction = z.infer<typeof extractionSchema>;

// Tool input → validated extraction, or null when the model's output does not
// conform (the job treats that as a permanent, human-readable failure — the
// draft column simply stays empty and the doctor enters values manually).
export function readLabExtraction(
  response: Pick<Anthropic.Message, "content">,
): LabExtraction | null {
  const block = response.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") return null;
  const parsed = extractionSchema.safeParse(block.input);
  return parsed.success ? parsed.data : null;
}
