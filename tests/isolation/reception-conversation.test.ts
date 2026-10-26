import { randomInt, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  members,
  practices,
} from "@/lib/db/tier1/schema";
import { recordInboundMessage } from "@/features/reception/server/conversation";

// TASK-049/074 (CI-blocking, live DB): the caller's utterances on a Recepția
// AI call — thread creation via the member-less system context, replay
// idempotency (CallSid#seq), append ordering, and practice isolation of the
// thread (RLS). Threads are 'voice' only: there is no WhatsApp (ADR-0002).

type ConversationRow = {
  id: string;
  patient_phone: string;
  channel: string;
  messages: { role: string; body: string; ts: string; twilioSid?: string }[];
  state: { botFrozen?: boolean; triage?: { matched: string; at: string } };
  last_message_at: string;
};

async function seedPractice() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_recep_${suffix}`,
      name: "Cabinet Reception",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: `+4031${String(randomInt(1e7)).padStart(7, "0")}`,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });
  const [assistant] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "assistant",
      displayName: "Asistenta Reception",
    })
    .returning({ id: members.id });
  const ctx: PracticeContext = {
    practiceId: practice.id,
    memberId: assistant.id,
    isAdmin: false,
    clinicalRole: "assistant",
  };
  return { practiceId: practice.id, ctx };
}

function readThread(ctx: PracticeContext, phone: string) {
  return runWithPracticeContext(ctx, async (tx) => {
    const rows = (await tx.execute(sql`
      select id, patient_phone, channel, messages, state, last_message_at
      from tier2.conversations
      where patient_phone = ${phone} and channel = 'voice'
    `)) as unknown as ConversationRow[];
    return rows;
  });
}

let seq = 0;
const sid = () => `CA${randomUUID().replace(/-/g, "")}#${++seq}`;

describe("reception conversations (TASK-049)", () => {
  it("first inbound message creates the thread; staff context can read it", async () => {
    const { practiceId, ctx } = await seedPractice();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    const result = await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "Bună ziua, aș dori o programare",
      twilioSid: sid(),
    });
    expect(result.duplicate).toBe(false);

    const rows = await readThread(ctx, phone);
    expect(rows).toHaveLength(1);
    expect(rows[0].channel).toBe("voice");
    expect(rows[0].messages).toHaveLength(1);
    expect(rows[0].messages[0].role).toBe("patient");
    expect(rows[0].messages[0].body).toBe("Bună ziua, aș dori o programare");
    expect(Date.parse(rows[0].messages[0].ts)).not.toBeNaN();
  });

  it("replaying the same utterance changes nothing (Twilio replay)", async () => {
    const { practiceId, ctx } = await seedPractice();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const messageSid = sid();

    const first = await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "prima",
      twilioSid: messageSid,
    });
    expect(first.duplicate).toBe(false);

    const replay = await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "prima (redelivered)",
      twilioSid: messageSid,
    });
    expect(replay.duplicate).toBe(true);

    const rows = await readThread(ctx, phone);
    expect(rows[0].messages).toHaveLength(1);
    expect(rows[0].messages[0].body).toBe("prima");
  });

  it("a second message appends in order and bumps last_message_at", async () => {
    const { practiceId, ctx } = await seedPractice();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "prima",
      twilioSid: sid(),
    });
    const [before] = await readThread(ctx, phone);

    await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "a doua",
      twilioSid: sid(),
    });
    const [after] = await readThread(ctx, phone);

    expect(after.id).toBe(before.id); // same thread, not a fork
    expect(after.messages.map((m) => m.body)).toEqual(["prima", "a doua"]);
    expect(Date.parse(String(after.last_message_at))).toBeGreaterThanOrEqual(
      Date.parse(String(before.last_message_at)),
    );
  });

  it("urgent triage freezes the thread atomically with the 112 reply (TASK-050)", async () => {
    const { practiceId, ctx } = await seedPractice();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const messageSid = sid();

    const result = await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "am durere in piept",
      twilioSid: messageSid,
      triage: { matched: "durere in piept", reply: "Sunați la 112." },
    });
    expect(result.duplicate).toBe(false);

    const [row] = await readThread(ctx, phone);
    expect(row.messages.map((m) => m.role)).toEqual(["patient", "agent"]);
    expect(row.messages[1].body).toBe("Sunați la 112.");
    expect(row.state.botFrozen).toBe(true);
    expect(row.state.triage?.matched).toBe("durere in piept");

    // Replaying the urgent SID appends nothing.
    const replay = await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "am durere in piept",
      twilioSid: messageSid,
      triage: { matched: "durere in piept", reply: "Sunați la 112." },
    });
    expect(replay.duplicate).toBe(true);

    // A later normal message appends but does NOT clear the freeze.
    await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "multumesc",
      twilioSid: sid(),
    });
    const [after] = await readThread(ctx, phone);
    expect(after.messages).toHaveLength(3);
    expect(after.state.botFrozen).toBe(true);
  });

  it("another practice cannot see the thread (RLS)", async () => {
    const { practiceId } = await seedPractice();
    const { ctx: otherCtx } = await seedPractice();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    await recordInboundMessage({
      practiceId,
      patientPhone: phone,
      body: "confidențial",
      twilioSid: sid(),
    });

    expect(await readThread(otherCtx, phone)).toHaveLength(0);
  });
});
