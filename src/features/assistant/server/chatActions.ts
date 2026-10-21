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

// Where the doctor is (pathname + breadcrumb), for "ce văd aici?". Context,
// not instructions: one line, no newlines, capped.
const oneLine = (max: number) => z.string().max(max).transform((s) => s.replace(/\s+/g, " ").trim());
const pageSchema = z
  .object({ path: oneLine(200).pipe(z.string().regex(/^\/[^\s]*$/)), trail: z.array(oneLine(80)).max(5) })
  .nullish();

export type AskResult =
  | { ok: true; text: string; cards: AssistantCard[] }
  | { ok: false; error: string };

export async function askAssistant(input: {
  history: z.infer<typeof historySchema>;
  page?: z.input<typeof pageSchema>;
}): Promise<AskResult> {
  const parsed = historySchema.safeParse(input.history);
  if (!parsed.success) return { ok: false, error: "Mesaj invalid." };
  const page = pageSchema.safeParse(input.page);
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
      page: page.success ? page.data : null,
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
