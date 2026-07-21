import "server-only";

import type Anthropic from "@anthropic-ai/sdk";

import { executeReadTool } from "@/features/assistant/server/tools.read";
import {
  executeWriteTool,
  WRITE_TOOL_NAMES,
} from "@/features/assistant/server/tools.write";
import { getAssistantConfig } from "@/features/assistant/server/config";
import { personaAddendum } from "@/lib/ai/prompts/assistant-persona";
import type { PracticeContext } from "@/lib/auth/context";
import { runClaude } from "@/lib/ai/client";
import { formatAppTime } from "@/lib/datetime";

// Doctor-facing assistant agent (TASK-100, spec §3.2). Reception-agent
// shape: Claude tool-calling loop, Haiku for most turns, Sonnet escalation
// for multi-step synthesis (deterministic rule: ≥3 tool calls in one turn →
// the final synthesis runs on the escalated route). Physician-scoping is
// STRUCTURAL — every tool goes through tools.read.ts under the caller's
// context; no prompt can widen it.
//
// Provenance: tool results may contain the physician's own patients' PHI —
// the sanctioned 'authorizedPhysicianContext' amendment (TASK-101). Ships
// dark for real practices until the DPIA checklist completes.

const MAX_STEPS = 6;
const ESCALATE_AFTER_TOOLS = 3;

export const READ_TOOLS: Anthropic.Tool[] = [
  {
    name: "getSchedule",
    description:
      "Programul MEU (medicul autentificat): programările dintr-un interval. fromIso implicit = azi.",
    input_schema: {
      type: "object",
      properties: {
        fromIso: { type: "string", description: "Începutul, ISO 8601. Implicit azi." },
        days: { type: "integer", minimum: 1, maximum: 14 },
      },
    },
  },
  {
    name: "getPatientSummary",
    description:
      "Rezumatul ultimei vizite a unui pacient DE-AL MEU, după nume. Poate întoarce candidați multipli — cere clarificare.",
    input_schema: {
      type: "object",
      properties: { name: { type: "string" } },
      required: ["name"],
    },
  },
  {
    name: "getPatientHistory",
    description: "Istoricul vizitelor unui pacient de-al meu (implicit ultimele 5).",
    input_schema: {
      type: "object",
      properties: {
        name: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
      required: ["name"],
    },
  },
  {
    name: "getFollowupsDue",
    description: "Follow-up-urile mele active (programate, trimise, cu răspuns, escaladate).",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "getRecallList",
    description:
      "Pacienții mei restanți la control: fără nicio vizită în ultimele N luni (implicit 6).",
    input_schema: {
      type: "object",
      properties: { months: { type: "integer", minimum: 1, maximum: 36 } },
    },
  },
  {
    name: "getBillingStatus",
    description: "Situația facturilor pentru programările mele: emise neîncasate + ciorne.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "getPendingReviews",
    description: "Notele mele în așteptarea revizuirii (coada de revizuire).",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "getMyActivityStats",
    description: "Activitatea mea: vizite confirmate luna aceasta, note în așteptare, rețete.",
    input_schema: { type: "object", properties: {} },
  },
];

// Write tools return PROPOSALS only (TASK-103): nothing is booked, mutat sau
// trimis până când medicul confirmă pe card. The commit path is a separate
// server action the model cannot call.
export const WRITE_TOOLS: Anthropic.Tool[] = [
  {
    name: "proposeBooking",
    description:
      "PROPUNE o programare pentru un pacient de-al meu (nu o creează). Medicul confirmă pe card.",
    input_schema: {
      type: "object",
      properties: {
        patientName: { type: "string" },
        visitTypeName: { type: "string", description: "Opțional; implicit primul tip activ." },
        startsAtIso: { type: "string", description: "Data/ora propusă, ISO 8601." },
      },
      required: ["patientName", "startsAtIso"],
    },
  },
  {
    name: "proposeReschedule",
    description:
      "PROPUNE reprogramarea următoarei programări a unui pacient de-al meu. Medicul confirmă pe card.",
    input_schema: {
      type: "object",
      properties: {
        patientName: { type: "string" },
        startsAtIso: { type: "string" },
      },
      required: ["patientName", "startsAtIso"],
    },
  },
  {
    name: "proposeCancellation",
    description:
      "PROPUNE anularea următoarei programări a unui pacient de-al meu. Medicul confirmă pe card.",
    input_schema: {
      type: "object",
      properties: { patientName: { type: "string" } },
      required: ["patientName"],
    },
  },
  {
    name: "proposeFollowupMessage",
    description:
      "PROPUNE un mesaj WhatsApp către un pacient de-al meu. Medicul îl vede și îl trimite de pe card; nu se trimite automat.",
    input_schema: {
      type: "object",
      properties: {
        patientName: { type: "string" },
        message: { type: "string", description: "Textul mesajului, în română." },
      },
      required: ["patientName", "message"],
    },
  },
];

// Plain system prompt (persona lands in TASK-105 on top of this).
export function buildAssistantSystemPrompt(input: {
  physicianName: string;
  assistantName: string;
  nowLocal: string;
}): string {
  return `Ești ${input.assistantName}, asistentul automat al medicului ${input.physicianName} din aplicația NeuralMed. Ești un instrument pentru MEDIC — nu vorbești niciodată cu pacienții.

Acum este ${input.nowLocal} (ora României).

Reguli:
- Răspunzi DOAR pe baza datelor întoarse de instrumente. Nu inventezi pacienți, programări sau valori.
- Vezi exclusiv datele medicului autentificat — pacienții lui, programul lui, facturile lui.
- NU oferi diagnostice, interpretări clinice sau recomandări de tratament. Organizezi ce există deja în fișe; decizia medicală aparține medicului.
- Dacă un nume de pacient e ambiguu (mai mulți candidați), cere clarificare.
- Acțiunile (programări, reprogramări, anulări, mesaje) sunt DOAR propuneri — instrumentele propose* nu execută nimic; medicul confirmă pe card. Nu promite niciodată că "am făcut" o acțiune, ci "am pregătit propunerea".
- Ești un asistent automat și o spui deschis dacă ești întrebat.
- Răspunzi în română, concis, la obiect.`;
}

export type AssistantCard = { tool: string; data: unknown };

export type AssistantTurnResult = {
  text: string;
  cards: AssistantCard[];
  escalated: boolean;
};

type AgentDeps = { runClaudeFn?: typeof runClaude };

export async function runAssistantTurn(
  ctx: PracticeContext,
  input: {
    physicianName: string;
    history: Anthropic.MessageParam[]; // ends with the user's message
  },
  deps: AgentDeps = {},
): Promise<AssistantTurnResult> {
  const runClaudeFn = deps.runClaudeFn ?? runClaude;
  const config = await getAssistantConfig(ctx.memberId);
  const base = buildAssistantSystemPrompt({
    physicianName: input.physicianName,
    assistantName: config.assistantName,
    nowLocal: formatAppTime(new Date(), "EEEE, d MMMM yyyy, HH:mm"),
  });
  // Persona overlay (TASK-105): opt-in via a custom name; the plain rules
  // above always precede it, and self-identification is restated inside.
  const persona = personaAddendum(config);
  const system = persona ? `${base}\n\n${persona}` : base;

  const messages: Anthropic.MessageParam[] = [...input.history];
  const cards: AssistantCard[] = [];
  let toolCalls = 0;
  let escalated = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    // Deterministic escalation: heavy multi-tool turns synthesize on Sonnet.
    const task = toolCalls >= ESCALATE_AFTER_TOOLS ? "chat_escalated" : "chat";
    escalated = escalated || task === "chat_escalated";
    const response = await runClaudeFn({
      task,
      source: "authorizedPhysicianContext",
      practiceId: ctx.practiceId,
      system,
      messages,
      tools: [...READ_TOOLS, ...WRITE_TOOLS],
      maxTokens: 1536,
    });

    const toolUses = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === "tool_use",
    );
    if (toolUses.length === 0) {
      const text = response.content
        .flatMap((b) => (b.type === "text" ? [b.text] : []))
        .join("")
        .trim();
      return { text, cards, escalated };
    }

    messages.push({ role: "assistant", content: response.content });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of toolUses) {
      toolCalls++;
      try {
        const input = (call.input ?? {}) as Record<string, unknown>;
        const data = WRITE_TOOL_NAMES.has(call.name)
          ? await executeWriteTool(ctx, call.name, input) // proposal only
          : await executeReadTool(ctx, call.name, input);
        cards.push({ tool: call.name, data });
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: JSON.stringify(data),
        });
      } catch (err) {
        // Tool failures are surfaced to the model as errors, never crash the
        // turn. No PHI in the error string.
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          content: `eroare: ${err instanceof Error ? err.message : "necunoscută"}`,
          is_error: true,
        });
      }
    }
    messages.push({ role: "user", content: results });
  }

  return {
    text: "Nu am reușit să închei răspunsul — reformulați, vă rog, întrebarea.",
    cards,
    escalated,
  };
}
