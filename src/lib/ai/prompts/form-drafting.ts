import type Anthropic from "@anthropic-ai/sdk";

// Prompt + tool contract for uploaded-document → FormSchema drafting
// (TASK-023, FR-002). The tool's input_schema mirrors the FormSchema Zod
// contract so Claude's output is structurally close by construction; the
// Zod parse (with one feedback retry) is the authoritative gate.

export const FORM_DRAFTING_SYSTEM = `Ești un asistent care transformă formulare medicale românești (PDF/Word) în scheme de formular structurate pentru platforma NeuralMed.

Primești textul extras dintr-un document al unui cabinet medical din România. Sarcina ta: reconstruiește formularul ca schemă de câmpuri, păstrând ordinea, limbajul și structura documentului original.

Reguli:
- Etichetele câmpurilor rămân în română, exact cum apar în document (corectează doar greșeli evidente de extragere).
- key: snake_case ASCII derivat din etichetă (ex. "Tensiune arterială" → "tensiune_arteriala"), unic în schemă.
- Alege tipul cel mai potrivit: text (rând scurt), textarea (răspuns liber), number (+ unit dacă documentul indică o unitate: mmHg, bpm, kg, cm), scale (scale numerice 1–10), checkbox (da/nu, bifă), select / multiselect (liste de variante din document — pune variantele în options), date (date calendaristice), section (titluri de secțiune din document).
- required: true doar dacă documentul marchează explicit câmpul ca obligatoriu; altfel false.
- safetyType — folosește EXACT când se potrivește:
  - "icd10" pe câmpul de diagnostic (cod ICD / diagnostic principal)
  - "medication" pe câmpuri de tratament/medicație/rețetă
- aiInstructions: adaugă doar unde extragerea din conversație ar fi ambiguă (scurt, în română).
- NU inventa câmpuri care nu există în document. NU adăuga câmpuri administrative proprii.
- title: titlul documentului (sau unul concis derivat din conținut).

Răspunde EXCLUSIV prin unealta propose_form_schema.`;

// JSON Schema mirror of the FormSchema contract (schema.ts).
export const PROPOSE_FORM_SCHEMA_TOOL: Anthropic.Tool = {
  name: "propose_form_schema",
  description:
    "Propune schema de formular reconstruită din documentul încărcat.",
  input_schema: {
    type: "object" as const,
    required: ["title", "locale", "fields"],
    properties: {
      title: { type: "string", maxLength: 160 },
      locale: { type: "string", enum: ["ro"] },
      fields: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          required: ["key", "label", "type", "required"],
          properties: {
            key: { type: "string", pattern: "^[a-z][a-z0-9_]*$", maxLength: 64 },
            label: { type: "string", minLength: 1, maxLength: 200 },
            type: {
              type: "string",
              enum: [
                "text",
                "textarea",
                "number",
                "scale",
                "checkbox",
                "select",
                "multiselect",
                "date",
                "section",
              ],
            },
            required: { type: "boolean" },
            options: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                required: ["value", "label"],
                properties: {
                  value: { type: "string", minLength: 1, maxLength: 120 },
                  label: { type: "string", minLength: 1, maxLength: 200 },
                },
              },
            },
            unit: { type: "string", minLength: 1, maxLength: 20 },
            aiInstructions: { type: "string", maxLength: 500 },
            // "red_flag" is not offered to the drafting model (audit W0-1):
            // nothing consumes it, so an AI-drafted form would carry an inert
            // safety tag the builder then describes to the physician. Re-add
            // in W7 with the escalation routing.
            safetyType: {
              type: "string",
              enum: ["icd10", "medication"],
            },
          },
        },
      },
    },
  },
};

export function draftingUserMessage(documentText: string): string {
  return `Textul extras din documentul încărcat:\n\n<document>\n${documentText}\n</document>\n\nReconstruiește formularul ca schemă.`;
}

export function retryFeedbackMessage(errors: string): string {
  return `Schema propusă a picat validarea contractului. Corectează EXACT aceste probleme și propune schema din nou, integral:\n\n${errors}`;
}

/**
 * The two turns that ask for a corrected schema after an invalid one. The
 * errors answer the model's tool_use as its tool_result: the API refuses a
 * plain user text right after a tool_use, which made every retry fail.
 */
export function retryTurns(
  firstContent: Anthropic.ContentBlock[],
  errors: string,
): [Anthropic.MessageParam, Anthropic.MessageParam] {
  const toolUse = firstContent.find((b) => b.type === "tool_use");
  const feedback = retryFeedbackMessage(errors);
  return [
    { role: "assistant", content: firstContent },
    toolUse && toolUse.type === "tool_use"
      ? { role: "user", content: [{ type: "tool_result", tool_use_id: toolUse.id, is_error: true, content: feedback }] }
      : { role: "user", content: feedback },
  ];
}
