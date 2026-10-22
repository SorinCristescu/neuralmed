import { createHmac, randomUUID } from "node:crypto";

import type Anthropic from "@anthropic-ai/sdk";
import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { POST } from "@/app/api/webhooks/twilio/whatsapp/route";
import { runClaude, type RunClaudeParams } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// TASK-054 (CI-blocking, live DB): mocked-Twilio e2e of Flow 3 — a signed
// webhook POST drives triage, the (mocked-model) agent, real calendar
// writes, thread persistence, staff tasks, and the PostHog metric hooks
// (IDs only), asserting on the actual TwiML responses.

vi.mock("@/lib/ai/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/ai/client")>()),
  runClaude: vi.fn(),
}));
const runClaudeMock = vi.mocked(runClaude);

const AUTH_TOKEN = "e2e-twilio-token";
const WEBHOOK_URL = "https://app.example.test/api/webhooks/twilio/whatsapp";

// PostHog collector — trackServer posts to <host>/capture/.
const captured: { event: string; distinct_id: string; properties: Record<string, unknown> }[] = [];

beforeEach(() => {
  captured.length = 0;
  runClaudeMock.mockReset();
  vi.stubEnv("TWILIO_AUTH_TOKEN", AUTH_TOKEN);
  vi.stubEnv("TWILIO_ACCOUNT_SID", ""); // REST outbound stays skipped
  vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_e2e");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      if (String(url).includes("/capture/")) {
        captured.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ status: 1 }), { status: 200 });
      }
      throw new Error(`unexpected fetch in e2e: ${String(url)}`);
    }),
  );
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function signedPost(params: Record<string, string>): NextRequest {
  const data =
    WEBHOOK_URL +
    Object.keys(params)
      .sort()
      .map((k) => k + params[k])
      .join("");
  const signature = createHmac("sha1", AUTH_TOKEN)
    .update(data, "utf8")
    .digest("base64");
  const u = new URL(WEBHOOK_URL);
  return new NextRequest(WEBHOOK_URL, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-twilio-signature": signature,
      "x-forwarded-proto": u.protocol.replace(":", ""),
      "x-forwarded-host": u.host,
    },
    body: new URLSearchParams(params).toString(),
  });
}

const sid = () => `SM${randomUUID().replace(/-/g, "")}`;
const phone = () =>
  `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

function inbound(to: string, from: string, body: string, messageSid = sid()) {
  return {
    MessageSid: messageSid,
    From: `whatsapp:${from}`,
    To: `whatsapp:${to}`,
    Body: body,
  };
}

const assistantMsg = (content: unknown[], stop: "end_turn" | "tool_use") =>
  ({
    id: `msg_${randomUUID().slice(0, 8)}`,
    type: "message",
    role: "assistant",
    model: "scripted",
    content,
    stop_reason: stop,
    stop_sequence: null,
    usage: { input_tokens: 1, output_tokens: 1 },
  }) as unknown as Anthropic.Message;

async function seedClinic() {
  const suffix = randomUUID().slice(0, 12);
  const receptionPhone = `+4074${suffix.replace(/\D/g, "0").slice(0, 7)}`;
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_e2e_${suffix}`,
      name: "Cabinet E2E",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: receptionPhone,
    // Inbound arrives on this number AND the booking confirmation goes back
    // out over it, so the practice must record it as its WhatsApp sender —
    // outbound no longer falls back to the voice number (Twilio 63007).
    whatsappSenderId: receptionPhone,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. EndToEnd",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({
      practiceId: practice.id,
      memberId: doc.id,
      weekday,
      startTime: "09:00",
      endTime: "17:00",
    });
  }
  const [vt] = await db1
    .insert(visitTypes)
    .values({
      practiceId: practice.id,
      name: "Consultație cardiologie",
      specialty: "cardiologie",
      durationMin: 30,
    })
    .returning({ id: visitTypes.id });
  const [assistant] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "assistant",
      displayName: "Asistenta E2E",
    })
    .returning({ id: members.id });
  const staffCtx: PracticeContext = {
    practiceId: practice.id,
    memberId: assistant.id,
    isAdmin: false,
    clinicalRole: "assistant",
  };
  return { practiceId: practice.id, receptionPhone, visitTypeId: vt.id, staffCtx };
}

function readThread(ctx: PracticeContext, patientPhone: string) {
  return runWithPracticeContext(ctx, async (tx) => {
    const rows = (await tx.execute(sql`
      select messages, state from tier2.conversations
      where patient_phone = ${patientPhone} and channel = 'whatsapp'
    `)) as unknown as {
      messages: { role: string; body: string }[];
      state: Record<string, unknown>;
    }[];
    return rows[0];
  });
}

const TOMORROW = (() => {
  const d = new Date(Date.now() + 24 * 3600_000);
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
})();

function lastToolResult(params: RunClaudeParams): unknown {
  const last = params.messages[params.messages.length - 1];
  if (!Array.isArray(last.content)) throw new Error("no tool results yet");
  const block = last.content.find(
    (b) => typeof b === "object" && b !== null && b.type === "tool_result",
  ) as { content?: string } | undefined;
  return JSON.parse(block?.content ?? "null");
}

describe("WhatsApp reception e2e (Flow 3, mocked Twilio + mocked model)", () => {
  it("rejects an unsigned/badly-signed webhook", async () => {
    const clinic = await seedClinic();
    const request = signedPost(inbound(clinic.receptionPhone, phone(), "salut"));
    request.headers.set("x-twilio-signature", "AAAA");
    expect((await POST(request)).status).toBe(401);
  });

  it("books end to end: inbound → agent → appointment + confirmation TwiML + booking_completed", async () => {
    const clinic = await seedClinic();
    const patient = phone();

    // First inbound: the deterministic transparency greeting — the model is
    // NEVER consulted before disclosure (phase-3 review).
    const first = await POST(
      signedPost(inbound(clinic.receptionPhone, patient, "Bună ziua")),
    );
    const firstXml = await first.text();
    expect(firstXml).toContain("asistentul virtual");
    expect(runClaudeMock).not.toHaveBeenCalled();

    let step = 0;
    runClaudeMock.mockImplementation(async (params) => {
      step++;
      if (step === 1)
        return assistantMsg(
          [
            {
              type: "tool_use",
              id: "t1",
              name: "check_availability",
              input: { visitTypeId: clinic.visitTypeId, from: TOMORROW },
            },
          ],
          "tool_use",
        );
      if (step === 2) {
        const result = lastToolResult(params) as {
          slots: { physicianId: string; startsAt: string; visitTypeId: string }[];
        };
        const earliest = result.slots[0];
        // The model only STAGES; the calendar is written once the patient
        // says "da" to the read-back (stage → read back → explicit yes).
        return assistantMsg(
          [
            {
              type: "tool_use",
              id: "t2",
              name: "stage_booking",
              input: {
                visitTypeId: earliest.visitTypeId,
                physicianId: earliest.physicianId,
                startsAt: earliest.startsAt,
                patientName: "Mihai E2E",
              },
            },
          ],
          "tool_use",
        );
      }
      // Read the staged summary back, as the prompt requires.
      const staged = lastToolResult(params) as { summary: string };
      return assistantMsg([{ type: "text", text: staged.summary }], "end_turn");
    });

    const params = inbound(
      clinic.receptionPhone,
      patient,
      "Vreau o programare la cardiologie",
    );
    const res = await POST(signedPost(params));
    expect(res.status).toBe(200);
    const xml = await res.text();
    expect(res.headers.get("Content-Type")).toBe("text/xml");
    expect(xml).toContain("Confirmați?");

    // Staged only: nothing in the calendar before the patient's "da".
    const before = (await db1.execute(sql`
      select id from tier1.appointments where practice_id = ${clinic.practiceId}
    `)) as unknown as unknown[];
    expect(before).toHaveLength(0);

    // The explicit yes commits the exact staged action — deterministically,
    // without another model call.
    const callsAtYes = runClaudeMock.mock.calls.length;
    const yes = inbound(clinic.receptionPhone, patient, "Da");
    const yesRes = await POST(signedPost(yes));
    // The reply says what was DONE (confirmedReply), never the read-back again.
    const yesXml = await yesRes.text();
    expect(yesXml).toContain("Gata, v-am programat:");
    expect(yesXml).not.toContain("Confirmați?");
    expect(runClaudeMock.mock.calls.length).toBe(callsAtYes);

    // Real appointment row, whatsapp provenance.
    const appts = (await db1.execute(sql`
      select id, channel from tier1.appointments
      where practice_id = ${clinic.practiceId}
    `)) as unknown as { id: string; channel: string }[];
    expect(appts).toHaveLength(1);
    expect(appts[0].channel).toBe("whatsapp");

    // Metric hook: booking_completed with IDs only.
    const booking = captured.find((c) => c.event === "booking_completed");
    expect(booking).toBeDefined();
    expect(booking!.distinct_id).toBe(`practice:${clinic.practiceId}`);
    expect(booking!.properties.appointmentId).toBe(appts[0].id);

    // Twilio redelivery of the SAME MessageSid: no second agent turn, no
    // second appointment, empty TwiML.
    const callsBefore = runClaudeMock.mock.calls.length;
    const replay = await POST(signedPost(yes));
    expect(await replay.text()).not.toContain("<Message>");
    expect(runClaudeMock.mock.calls.length).toBe(callsBefore);
    const after = (await db1.execute(sql`
      select id from tier1.appointments where practice_id = ${clinic.practiceId}
    `)) as unknown as unknown[];
    expect(after).toHaveLength(1);
  });

  it("urgency path: 112 TwiML, frozen thread, staff task, triage_escalated — model never called", async () => {
    const clinic = await seedClinic();
    const patient = phone();

    const res = await POST(
      signedPost(
        inbound(clinic.receptionPhone, patient, "Am durere în piept, ce fac?"),
      ),
    );
    expect(await res.text()).toContain("112");
    expect(runClaudeMock).not.toHaveBeenCalled();

    const thread = await readThread(clinic.staffCtx, patient);
    expect(thread.state.botFrozen).toBe(true);
    expect(thread.messages.map((m) => m.role)).toEqual(["patient", "agent"]);

    // Staff alert task exists and the metric fired with IDs only.
    const tasks = await runWithPracticeContext(clinic.staffCtx, async (tx) => {
      return (await tx.execute(sql`
        select source, detail from tier2.tasks where status = 'open'
      `)) as unknown as { source: string; detail: { patientPhone?: string } }[];
    });
    expect(
      tasks.some(
        (t) => t.source === "urgency_triage" && t.detail.patientPhone === patient,
      ),
    ).toBe(true);
    const event = captured.find((c) => c.event === "triage_escalated");
    expect(event).toBeDefined();
    expect(JSON.stringify(event!.properties)).not.toContain("durere"); // IDs only

    // Follow-up message on the frozen thread: recorded, but silent + no model.
    const followUp = await POST(
      signedPost(inbound(clinic.receptionPhone, patient, "bine, multumesc")),
    );
    expect(await followUp.text()).not.toContain("<Message>");
    expect(runClaudeMock).not.toHaveBeenCalled();
    expect((await readThread(clinic.staffCtx, patient)).messages).toHaveLength(3);
  });

  it("handoff path: staff task + handoff_created metric", async () => {
    const clinic = await seedClinic();
    const patient = phone();

    // Disclosure turn first.
    await POST(signedPost(inbound(clinic.receptionPhone, patient, "buna ziua")));
    expect(runClaudeMock).not.toHaveBeenCalled();

    runClaudeMock.mockResolvedValue(
      assistantMsg(
        [
          {
            type: "tool_use",
            id: "t1",
            name: "handoff",
            input: { reason: "cerere complexă" },
          },
        ],
        "tool_use",
      ),
    );

    const res = await POST(
      signedPost(inbound(clinic.receptionPhone, patient, "vreau un om")),
    );
    expect(await res.text()).toContain("coleg de la recepție");

    const event = captured.find((c) => c.event === "handoff_created");
    expect(event).toBeDefined();
    expect(typeof event!.properties.taskId).toBe("string");
    expect((await readThread(clinic.staffCtx, patient)).state.botFrozen).toBe(true);
  });
});
