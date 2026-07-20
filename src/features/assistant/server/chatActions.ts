"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { runAssistantTurn, type AssistantCard } from "@/features/assistant/server/agent";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";

// Assistant chat request path (TASK-102). Physician-only; the conversation
// lives client-side for the session (nothing persisted — the assistant is a
// query surface, not a record). History is size-capped so a runaway client
// can't ship megabytes into the prompt.

const historySchema = z
  .array(
    z.object({
      role: z.enum(["user", "assistant"]),
      content: z.string().min(1).max(4000),
    }),
  )
  .min(1)
  .max(30);

export type AskResult =
  | { ok: true; text: string; cards: AssistantCard[] }
  | { ok: false; error: string };

export async function askAssistant(input: {
  history: z.infer<typeof historySchema>;
}): Promise<AskResult> {
  const parsed = historySchema.safeParse(input.history);
  if (!parsed.success) return { ok: false, error: "Mesaj invalid." };
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) {
    return { ok: false, error: "Asistentul este disponibil doar medicilor." };
  }
  const [me] = await db1
    .select({ name: members.displayName })
    .from(members)
    .where(eq(members.id, ctx.memberId))
    .limit(1);

  try {
    const result = await runAssistantTurn(ctx, {
      physicianName: me?.name ?? "medic",
      history: parsed.data.map((m) => ({ role: m.role, content: m.content })),
    });
    return { ok: true, text: result.text, cards: result.cards };
  } catch (err) {
    console.error(
      "[assistant] turn failed:",
      err instanceof Error ? err.message : err,
    );
    return { ok: false, error: "Asistentul nu a putut răspunde — reîncercați." };
  }
}
