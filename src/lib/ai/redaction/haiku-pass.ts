import "server-only";

import { z } from "zod";

import { runClaude } from "@/lib/ai/client";
import { locateAll, type RedactionSpan } from "./spans";

// Redaction gate layer 3/3 — Haiku ambiguity pass (TASK-037). The
// deterministic layers can't decide "Popescu the patient" vs "Popescu the
// street"; Haiku reviews the ALREADY partially redacted text and reports
// residual identifiers as VERBATIM substrings (never offsets — models
// hallucinate offsets, but a quoted substring either occurs in the text or
// is discarded). Input has passed layers 1+2, so its source is
// 'tier2_redacted' — this call is itself part of the gate.

const RESIDUAL_TOOL = {
  name: "report_residual_pii",
  description:
    "Report personal identifiers still present in the partially redacted transcript.",
  input_schema: {
    type: "object" as const,
    properties: {
      items: {
        type: "array",
        items: {
          type: "object",
          properties: {
            text: {
              type: "string",
              description:
                "The identifier EXACTLY as it appears in the transcript (verbatim substring).",
            },
            kind: {
              type: "string",
              enum: ["person", "phone", "cnp", "other"],
            },
          },
          required: ["text", "kind"],
        },
      },
    },
    required: ["items"],
  },
};

const SYSTEM = `Ești un filtru de confidențialitate pentru transcrieri medicale românești.
Textul primit a fost deja parțial anonimizat — substituenții ca [NUME_1], [CNP_1], [TELEFON_1] marchează date deja eliminate.

Raportează prin unealta report_residual_pii orice identificator personal RĂMAS în text:
- nume sau prenume de persoane (pacient, aparținători, medici — inclusiv un nume singur, ex. „Popescu", când se referă la o persoană)
- numere de telefon, CNP-uri sau alte numere de identificare personală
- adrese de domiciliu, adrese de email (kind: "other")

NU raporta: denumiri de medicamente, diagnostice, denumiri de instituții medicale, orașe menționate ca locație de tratament, substituenții existenți [..._n], titluri fără nume („domnul doctor").

Fiecare item.text trebuie să fie substring VERBATIM din text. Dacă nu a rămas nimic, raportează items: [].`;

const responseSchema = z.object({
  items: z.array(
    z.object({
      text: z.string().min(2).max(200),
      kind: z.enum(["person", "phone", "cnp", "other"]),
    }),
  ),
});

type RunClaudeFn = typeof runClaude;

export async function findResidualSpans(
  partiallyRedactedText: string,
  practiceId: string,
  runClaudeFn: RunClaudeFn = runClaude,
): Promise<RedactionSpan[]> {
  const response = await runClaudeFn({
    task: "redact_pass",
    source: "tier2_redacted",
    practiceId,
    system: SYSTEM,
    messages: [{ role: "user", content: partiallyRedactedText }],
    tools: [RESIDUAL_TOOL],
    toolChoice: { type: "tool", name: RESIDUAL_TOOL.name },
    maxTokens: 2048,
  });

  const toolUse = response.content.find((b) => b.type === "tool_use");
  if (!toolUse || toolUse.type !== "tool_use") {
    throw new Error("redact_pass: model returned no tool call (fail closed)");
  }
  const parsed = responseSchema.safeParse(toolUse.input);
  if (!parsed.success) {
    throw new Error("redact_pass: malformed tool output (fail closed)");
  }

  return locateAll(partiallyRedactedText, parsed.data.items);
}
