import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  handleVoiceUtterance,
  openVoiceCall,
} from "@/features/reception/server/voiceAgent";
import type { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// TASK-074 (CI-blocking, live DB): the voice channel reuses the reception
// stack — transparency opening at call start, deterministic triage on every
// utterance (spoken 112 + staff task + frozen thread), agent turns persisted
// to the 'voice' conversation, and CallSid#seq idempotency.

const fakeClaude =
  (text: string): typeof runClaude =>
  async () =>
    ({ content: [{ type: "text", text }] }) as unknown as Awaited<
      ReturnType<typeof runClaude>
    >;

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_va_${suffix}`,
      name: "Cabinet Voce",
      specialty: "cardiologie",
      subscriptionTier: "premium",
    })
    .returning({ id: practices.id });
  const [assistant] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${suffix}`,
      role: "assistant",
      displayName: "Asist Voce",
    })
    .returning({ id: members.id });
  const staffCtx: PracticeContext = {
    practiceId: practice.id,
    memberId: assistant.id,
    isAdmin: false,
    clinicalRole: "assistant",
  };
  const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
  const callSid = `CA${randomUUID().replace(/-/g, "").slice(0, 32)}`;
  return {
    practiceId: practice.id,
    staffCtx,
    ctx: { practiceId: practice.id, callSid, callerPhone: phone },
    phone,
  };
}

const readThread = (staffCtx: PracticeContext, phone: string) =>
  runWithPracticeContext(staffCtx, async (tx) =>
    (await tx.execute(sql`
      select messages, state from tier2.conversations
      where patient_phone = ${phone} and channel = 'voice'
    `)) as unknown as {
      messages: { role: string; body: string }[];
      state: Record<string, unknown>;
    }[],
  );

describe("voice agent (TASK-074)", () => {
  it("call start speaks the self-identification opening and stamps transparency", async () => {
    const s = await seed();
    const opened = await openVoiceCall(s.ctx);
    expect(opened?.opening).toContain("asistentul vocal");
    // GDPR art. 13: the processing disclosure is spoken before any caller
    // words are processed (reception-flow audit, spec G8).
    expect(opened?.opening).toContain("procesat automat");
    expect(opened?.opening).toContain("Cabinet Voce");

    const [thread] = await readThread(s.staffCtx, s.phone);
    expect(thread.state.transparencySent).toBe(true);
    expect(thread.messages[0].role).toBe("agent");
    expect(thread.messages[0].body).toBe(opened!.opening);
  });

  it("a normal utterance runs the agent (voice prompts) and persists the turn", async () => {
    const s = await seed();
    await openVoiceCall(s.ctx);
    const result = await handleVoiceUtterance(
      s.ctx,
      { transcript: "aș vrea o programare", seq: 1 },
      { runClaudeFn: fakeClaude("Sigur. Pentru ce tip de consultație?") },
    );
    expect(result.urgent).toBe(false);
    expect(result.reply).toBe("Sigur. Pentru ce tip de consultație?");

    const [thread] = await readThread(s.staffCtx, s.phone);
    const bodies = thread.messages.map((m) => `${m.role}:${m.body}`);
    expect(bodies).toContain("patient:aș vrea o programare");
    expect(bodies).toContain("agent:Sigur. Pentru ce tip de consultație?");
  });

  it("an urgent utterance triages: spoken 112, staff task, frozen thread", async () => {
    const s = await seed();
    await openVoiceCall(s.ctx);
    const result = await handleVoiceUtterance(
      s.ctx,
      { transcript: "am dureri în piept și nu pot respira", seq: 1 },
      { runClaudeFn: fakeClaude("NU TREBUIE SĂ AJUNGĂ LA MODEL") },
    );
    expect(result.urgent).toBe(true);
    expect(result.reply).toContain("112");

    const [thread] = await readThread(s.staffCtx, s.phone);
    expect(thread.state.botFrozen).toBe(true);

    const tasks = await runWithPracticeContext(s.staffCtx, async (tx) =>
      (await tx.execute(sql`
        select source, detail from tier2.tasks
        where practice_id = ${s.practiceId} and status = 'open'
      `)) as unknown as { source: string; detail: Record<string, unknown> }[],
    );
    expect(tasks).toHaveLength(1);
    expect(tasks[0].source).toBe("urgency_triage");
    expect(tasks[0].detail.channel).toBe("voice");

    // A frozen thread stays silent on later utterances (the agent declines).
    const after = await handleVoiceUtterance(
      s.ctx,
      { transcript: "mai sunt aici", seq: 2 },
      { runClaudeFn: fakeClaude("nici asta") },
    );
    expect(after.reply).toBeNull();
  });

  it("a replayed utterance (same CallSid#seq) is idempotent — no second turn", async () => {
    const s = await seed();
    await openVoiceCall(s.ctx);
    await handleVoiceUtterance(
      s.ctx,
      { transcript: "bună ziua", seq: 1 },
      { runClaudeFn: fakeClaude("Bună ziua!") },
    );
    const replay = await handleVoiceUtterance(
      s.ctx,
      { transcript: "bună ziua", seq: 1 },
      { runClaudeFn: fakeClaude("REPLAY NU") },
    );
    expect(replay.reply).toBeNull();
    const [thread] = await readThread(s.staffCtx, s.phone);
    const patientMsgs = thread.messages.filter((m) => m.role === "patient");
    expect(patientMsgs).toHaveLength(1);
  });
});
