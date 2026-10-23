import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  flushQueuedOutbound,
  sendPracticeWhatsApp,
  type OutboundTransport,
} from "@/features/reception/server/messages";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { runWithAuditedSystemContext } from "@/lib/db/session";

// TASK-077 — PRD § Edge Cases (Reception): "Patient writes outside 24h
// window / template needed → free-form queued until window reopens." A
// windowClosed transport result queues on the conversation state; the next
// inbound flushes claim-first (duplicate webhooks can't double-send).

const PHONE = "+40711000111";
const FROM = "+40311000111";

let practiceId = "";

const windowClosed: OutboundTransport = async () => ({ windowClosed: true });

async function threadState() {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "conversation.read", resourceTable: "tier2.conversations" },
    async (tx) =>
      (await tx.execute(sql`
      select messages, state from tier2.conversations
      where practice_id = ${practiceId} and patient_phone = ${PHONE}
        and channel = 'whatsapp'
    `)) as unknown as {
        messages: { role: string; body: string; twilioSid?: string }[];
        state: { outboundQueue?: { body: string; ts: string }[] } | null;
      }[],
  );
  return rows[0] ?? null;
}

describe("reception 24h-window outbound queue", () => {
  it("seeds a practice", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Fereastră",
        specialty: "general",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;
    expect(practiceId).toBeTruthy();
  });

  it("a closed window QUEUES the message instead of failing — nothing mirrored yet", async () => {
    const delivered = await sendPracticeWhatsApp(
      { practiceId, fromNumber: FROM, patientPhone: PHONE, body: "Reminder 1" },
      windowClosed,
    );
    // true = accepted for delivery; the cron must NOT revert and re-send.
    expect(delivered).toBe(true);

    const thread = await threadState();
    expect(thread?.state?.outboundQueue).toHaveLength(1);
    expect(thread?.state?.outboundQueue?.[0].body).toBe("Reminder 1");
    // The thread mirror shows what the patient actually received: nothing.
    expect(thread?.messages).toHaveLength(0);
  });

  it("further closed-window sends append in order", async () => {
    await sendPracticeWhatsApp(
      { practiceId, fromNumber: FROM, patientPhone: PHONE, body: "Reminder 2" },
      windowClosed,
    );
    const thread = await threadState();
    expect(thread?.state?.outboundQueue?.map((q) => q.body)).toEqual([
      "Reminder 1",
      "Reminder 2",
    ]);
  });

  it("FLUSH sends everything oldest-first, mirrors into the thread, clears the queue", async () => {
    const sent: string[] = [];
    const transport: OutboundTransport = async (input) => {
      sent.push(input.body);
      return { sid: `SM${randomUUID().replaceAll("-", "").slice(0, 32)}` };
    };

    const result = await flushQueuedOutbound(
      { practiceId, fromNumber: FROM, patientPhone: PHONE },
      transport,
    );
    expect(result.sent).toBe(2);
    expect(sent).toEqual(["Reminder 1", "Reminder 2"]);

    const thread = await threadState();
    expect(thread?.state?.outboundQueue).toBeUndefined();
    expect(thread?.messages.map((m) => m.body)).toEqual([
      "Reminder 1",
      "Reminder 2",
    ]);
    expect(thread?.messages.every((m) => m.role === "agent" && m.twilioSid)).toBe(
      true,
    );
  });

  it("a second flush is a no-op (claim-first — duplicate webhooks can't double-send)", async () => {
    const result = await flushQueuedOutbound(
      { practiceId, fromNumber: FROM, patientPhone: PHONE },
      async () => {
        throw new Error("must not send");
      },
    );
    expect(result.sent).toBe(0);
  });

  it("a transport failure mid-flush re-queues the unsent remainder in order", async () => {
    await sendPracticeWhatsApp(
      { practiceId, fromNumber: FROM, patientPhone: PHONE, body: "A" },
      windowClosed,
    );
    await sendPracticeWhatsApp(
      { practiceId, fromNumber: FROM, patientPhone: PHONE, body: "B" },
      windowClosed,
    );
    await sendPracticeWhatsApp(
      { practiceId, fromNumber: FROM, patientPhone: PHONE, body: "C" },
      windowClosed,
    );

    let calls = 0;
    const flaky: OutboundTransport = async () => {
      calls++;
      if (calls === 1) {
        return { sid: `SM${randomUUID().replaceAll("-", "").slice(0, 32)}` };
      }
      throw new Error("twilio down");
    };
    const result = await flushQueuedOutbound(
      { practiceId, fromNumber: FROM, patientPhone: PHONE },
      flaky,
    );
    expect(result.sent).toBe(1);

    const thread = await threadState();
    expect(thread?.state?.outboundQueue?.map((q) => q.body)).toEqual(["B", "C"]);
  });

  it("the queue is capped — a long-silent patient gets the freshest 20, not a flood", async () => {
    // 3 already queued (B, C from above get re-flushed here first — clear
    // them deterministically by flushing with an always-ok transport).
    await flushQueuedOutbound(
      { practiceId, fromNumber: FROM, patientPhone: PHONE },
      async () => ({ sid: `SM${randomUUID().replaceAll("-", "").slice(0, 32)}` }),
    );

    for (let i = 1; i <= 23; i++) {
      await sendPracticeWhatsApp(
        { practiceId, fromNumber: FROM, patientPhone: PHONE, body: `Mesaj ${i}` },
        windowClosed,
      );
    }
    const thread = await threadState();
    expect(thread?.state?.outboundQueue).toHaveLength(20);
    // Newest kept: 4..23.
    const bodies = thread!.state!.outboundQueue!.map((q) => q.body);
    expect(bodies).toContain("Mesaj 23");
    expect(bodies).not.toContain("Mesaj 1");
  });

  // Spec #1, D3: whatever spelling a record holds, Twilio gets E.164.
  it("sends to the E.164 form of a number stored in national spelling", async () => {
    const to: string[] = [];
    const transport: OutboundTransport = async (input) => {
      to.push(input.to);
      return { sid: `SM${randomUUID().replaceAll("-", "").slice(0, 32)}` };
    };
    await sendPracticeWhatsApp(
      { practiceId, fromNumber: FROM, patientPhone: "0711 000 222", body: "Format" },
      transport,
    );
    expect(to).toEqual(["+40711000222"]);
  });
});
