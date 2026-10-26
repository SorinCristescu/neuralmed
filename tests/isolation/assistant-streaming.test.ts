import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { runAssistantTurn } from "@/features/assistant/server/agent";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Ticket #102: the same turn, streamed. Text written before a tool call is
// reset (the answer is the last step's text, as before); the final answer
// arrives piece by piece and equals the turn's result.

async function seed(): Promise<PracticeContext> {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_st_${suffix}`, name: "Cabinet Flux", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Flux" })
    .returning({ id: members.id });
  return { practiceId: practice.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };
}

type Reply = Awaited<ReturnType<typeof runClaude>>;

describe("assistant streaming (#102)", () => {
  it("streams the answer and resets the text of a step that turned to a tool", async () => {
    const ctx = await seed();
    let step = 0;
    const model: typeof runClaude = async (params) => {
      step++;
      if (step === 1) {
        params.onText?.("Mă uit în program…");
        return {
          content: [
            { type: "text", text: "Mă uit în program…" },
            { type: "tool_use", id: "t", name: "getSchedule", input: {} },
          ],
        } as unknown as Reply;
      }
      params.onText?.("Azi nu aveți ");
      params.onText?.("programări.");
      return { content: [{ type: "text", text: "Azi nu aveți programări." }] } as unknown as Reply;
    };
    const events: unknown[] = [];
    const result = await runAssistantTurn(
      ctx,
      { physicianName: "Dr. Flux", history: [{ role: "user", content: "Ce program am azi?" }] },
      { runClaudeFn: model, onEvent: (e) => events.push(e) },
    );
    expect(events).toEqual([
      { type: "text", delta: "Mă uit în program…" },
      { type: "reset" },
      { type: "text", delta: "Azi nu aveți " },
      { type: "text", delta: "programări." },
    ]);
    // The same result as without streaming.
    expect(result.text).toBe("Azi nu aveți programări.");
    expect(result.cards.map((c) => c.tool)).toEqual(["getSchedule"]);
  });

  it("runs as before without a listener: no text pieces are asked for", async () => {
    const ctx = await seed();
    let asked = false;
    const model: typeof runClaude = async (params) => {
      asked = asked || typeof params.onText === "function";
      return { content: [{ type: "text", text: "Bună ziua." }] } as unknown as Reply;
    };
    const result = await runAssistantTurn(ctx, { physicianName: "Dr. Flux", history: [{ role: "user", content: "Salut" }] }, { runClaudeFn: model });
    expect(asked).toBe(false);
    expect(result.text).toBe("Bună ziua.");
  });
});
