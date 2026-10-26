"use server";

import { runAssistantTurn, type AssistantCard } from "@/features/assistant/server/agent";
import { prepareAssistantTurn, type AssistantRequestInput } from "@/features/assistant/server/chatRequest";
import type { TurnTrace } from "@/features/assistant/turnMemory";

// Assistant chat request path (TASK-102), the whole answer at once. The panel
// streams through api/assistant/chat (#102); both check the request the same
// way (chatRequest.ts).

export type AskResult =
  | { ok: true; text: string; cards: AssistantCard[]; trace: TurnTrace[] }
  | { ok: false; error: string };

export async function askAssistant(input: AssistantRequestInput): Promise<AskResult> {
  const prepared = await prepareAssistantTurn(input);
  if (!prepared.ok) return { ok: false, error: prepared.error };
  const { ctx, ...turn } = prepared.turn;
  try {
    const result = await runAssistantTurn(ctx, turn);
    return { ok: true, text: result.text, cards: result.cards, trace: result.trace };
  } catch (err) {
    console.error(
      "[assistant] turn failed:",
      err instanceof Error ? err.message : err,
    );
    return { ok: false, error: "Asistentul nu a putut răspunde — reîncercați." };
  }
}
