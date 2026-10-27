import type Anthropic from "@anthropic-ai/sdk";

// Follow-up free-text classification (TASK-062, FR-023). Haiku sorts a
// patient's free-text follow-up reply into a 3-way triage. The cardinal
// rule: ANYTHING ambiguous or uncertain resolves to needs_attention — never
// stable. Stable is reserved for a clearly-fine reply; urgent for clear
// red-flag / emergency language. The code layer enforces the same default
// if the model's output is missing or off-enum.

export type FollowupClass = "stable" | "needs_attention" | "urgent";

export const CLASSIFY_SYSTEM = `Ești un asistent care triază răspunsurile pacienților la un mesaj de urmărire post-consultație. Clasifici răspunsul în EXACT una din trei categorii, din perspectiva siguranței pacientului:

- "stable" — pacientul spune CLAR că se simte bine, fără acuze noi. Doar când nu există nicio îndoială.
- "needs_attention" — orice acuză, simptom persistent, întrebare medicală, nemulțumire, SAU orice mesaj neclar/ambiguu. Aceasta este categoria IMPLICITĂ: dacă ai vreo îndoială, alege "needs_attention".
- "urgent" — limbaj care sugerează o urgență medicală: durere în piept severă, dificultăți de respirație, pierderea cunoștinței, hemoragie, gânduri de autovătămare, sau formulări echivalente.

Reguli:
- NU pune diagnostice și NU da sfaturi. Doar clasifici.
- În caz de incertitudine, NICIODATĂ "stable" — alege "needs_attention".
- Răspunde DOAR prin apelul funcției classify_followup.`;

export const CLASSIFY_TOOL: Anthropic.Tool = {
  name: "classify_followup",
  description:
    "Clasifică răspunsul pacientului la mesajul de urmărire în stable / needs_attention / urgent.",
  input_schema: {
    type: "object",
    properties: {
      classification: {
        type: "string",
        enum: ["stable", "needs_attention", "urgent"],
      },
    },
    required: ["classification"],
  },
};

export function buildClassifyMessages(
  question: string,
  reply: string,
): Anthropic.MessageParam[] {
  return [
    {
      role: "user",
      content:
        `Întrebarea de urmărire: ${question}\n` +
        `Răspunsul pacientului: ${reply}`,
    },
  ];
}

// Read the model's classification, defaulting to needs_attention on ANY
// deviation (no tool call, off-enum, missing) — the uncertainty-escalates
// rule made mechanical (FR-023). Never returns stable by default.
export function readClassification(
  content: Anthropic.Message["content"],
): FollowupClass {
  for (const block of content) {
    if (block.type === "tool_use" && block.name === "classify_followup") {
      const value = (block.input as { classification?: unknown })
        ?.classification;
      if (value === "stable" || value === "urgent") return value;
      // Explicit needs_attention OR anything unexpected → needs_attention.
      return "needs_attention";
    }
  }
  return "needs_attention";
}
