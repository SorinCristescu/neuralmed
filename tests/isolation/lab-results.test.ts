import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  addLabResultForContext,
  confirmLabResultForContext,
  listPatientLabResultsForContext,
} from "@/features/lab/server/results";
import {
  labAvailabilityBody,
  sendLabAvailabilityNotification,
} from "@/features/notifications/server/labs";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  practices,
} from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";
import { sql } from "drizzle-orm";

// W2 lab results + TASK-094: ranges stored as issued (no judgment
// computed), per-value 🔴 confirm, physician scoping, and the availability
// nudge that carries NO clinical content and only ever follows a confirm.

const drId = randomUUID();
const otherDr = randomUUID();
const patientId = randomUUID();
const PHONE = "+40733000444";

let practiceId = "";
let resultId = "";

const ctx = (memberId: string = drId): PracticeContext => ({
  practiceId,
  memberId,
  isAdmin: false,
  clinicalRole: "physician",
});

describe("lab results", () => {
  it("seeds a practice + patient and records a DRAFT result as issued", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Lab",
        specialty: "general",
      })
      .returning({ id: practices.id });
  await db1.insert(cabinetTelephony).values({
    practiceId: practice.id,
    realPhone: "+40212000000",
    twilioNumber: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    // This suite asserts a WhatsApp send, so the practice needs a REGISTERED
    // WhatsApp sender — outboundSenderFor no longer falls back to the voice
    // number, which live Twilio rejects with 63007.
    whatsappSenderId: `+4031${randomUUID().replace(/\D/g, "0").slice(0, 7)}`,
    forwardingVerified: true,
    aiReceptionEnabled: true,
  });
    practiceId = practice.id;

    await runWithPracticeContext(ctx(), (tx) =>
      tx.execute(sql`
        insert into tier2.patients (id, full_name, phone, created_by_practice_id)
        values (${patientId}, 'Pacient Lab', ${PHONE}, ${practiceId})
      `),
    );

    const added = await addLabResultForContext(ctx(), {
      patientId,
      labTestRef: null,
      testName: "Hemoglobină",
      performedByLab: "Synevo",
      collectedAt: "2026-07-20",
      valueText: "11.2",
      unit: "g/dL",
      referenceRange: "12.0 – 15.5",
      note: null,
    });
    expect(added.ok).toBe(true);
    if (added.ok) resultId = added.resultId;

    const list = await listPatientLabResultsForContext(ctx(), { patientId });
    expect(list).toHaveLength(1);
    expect(list[0].status).toBe("draft");
    // The range is stored verbatim; the value sits below it and NOTHING in
    // the view says so — no flag, no computed judgment.
    expect(list[0].referenceRange).toBe("12.0 – 15.5");
    expect(JSON.stringify(list[0])).not.toMatch(/abnormal|anormal|flag/i);
  });

  it("a colleague neither sees nor confirms the result (treating-physician scope)", async () => {
    const foreign = await listPatientLabResultsForContext(ctx(otherDr), { patientId });
    expect(foreign).toHaveLength(0);

    const confirm = await confirmLabResultForContext(ctx(otherDr), { resultId });
    expect(confirm.ok).toBe(false);
  });

  it("CONFIRM is single-shot and returns the patient for the nudge", async () => {
    const confirmed = await confirmLabResultForContext(ctx(), { resultId });
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) expect(confirmed.patientId).toBe(patientId);

    const again = await confirmLabResultForContext(ctx(), { resultId });
    expect(again.ok).toBe(false);
  });

  it("the availability nudge carries NO values and reaches the patient's phone", async () => {
    const sends: { to: string; body: string }[] = [];
    const outcome = await sendLabAvailabilityNotification(
      ctx(),
      { patientId },
      async (input) => {
        sends.push({ to: input.to, body: input.body });
        return { sid: `SM${randomUUID().replaceAll("-", "").slice(0, 32)}` };
      },
    );
    expect(outcome.sent).toBe(true);
    expect(sends).toHaveLength(1);
    expect(sends[0].to).toBe(PHONE);
    // Availability only: no test name, no value, no range in the body.
    expect(sends[0].body).not.toContain("Hemoglobină");
    expect(sends[0].body).not.toContain("11.2");
    expect(sends[0].body).toContain("rezultatele analizelor");
    expect(sends[0].body).toBe(labAvailabilityBody("Cabinet Test Lab"));
  });
});
