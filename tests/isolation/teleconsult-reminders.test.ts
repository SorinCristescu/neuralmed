import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { PatientEmail, PatientEmailSender } from "@/features/notifications/server/patient-email";
import { bookAppointmentForContext } from "@/features/schedule/server/appointments";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, memberAvailability, members, practices, visitTypes } from "@/lib/db/tier1/schema";
import { sendDueReminders } from "@/inngest/send-reminders";
import { sendDueTeleconsultReminders } from "@/inngest/send-teleconsult-reminders";

// The Teleconsultație's memento (#252, Q-B4): once, 10–15 minutes before,
// e-mail and push; the 24 h memento of a visit in the cabinet never goes to
// a Teleconsultație. Run with TELEMEDICINE_ENABLED=1 (or in the demo).

async function setup() {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_tr_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Memento",
      specialty: "cardiologie",
      telemedicineEnabled: true,
      settings: { telemedicine: { contact: "0722", support: "office@neuralmed.io", confirmedAt: new Date().toISOString() } },
    })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: p.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Memento",
      specialty: "cardiologie",
      teleconsultEnabled: true,
      teleconsultTestPassedAt: new Date(),
    })
    .returning({ id: members.id });
  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({ practiceId: p.id, memberId: doc.id, weekday, startTime: "00:00", endTime: "23:59", modality: "both" });
  }
  const [video] = await db1
    .insert(visitTypes)
    .values({ practiceId: p.id, name: "Video", specialty: "cardiologie", durationMin: 20, modality: "video", priceCents: 20000 })
    .returning({ id: visitTypes.id });
  const ctx: PracticeContext = { practiceId: p.id, memberId: doc.id, isAdmin: true, clinicalRole: "physician" };
  return { ctx, physicianId: doc.id, video: video.id };
}

describe("the Teleconsultație memento (#252)", () => {
  it("goes once, 10–15 minutes before, and the 24 h memento skips it", async () => {
    const s = await setup();
    const startsAt = new Date(Date.now() + 12 * 60_000);
    const booked = await bookAppointmentForContext(
      s.ctx,
      {
        visitTypeId: s.video,
        physicianId: s.physicianId,
        startsAt,
        channel: "staff",
        patient: { name: "Ion Memento", phone: `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`, email: `m.${randomUUID().slice(0, 6)}@exemplu.ro` },
      },
      { email: async () => true },
    );
    if (!booked.ok) throw new Error(JSON.stringify(booked));

    const sent: PatientEmail[] = [];
    const email: PatientEmailSender = async (e) => (sent.push(e), true);
    await sendDueReminders({ email, push: async () => ({ sent: 0 }) as never });
    expect(sent.filter((e) => e.subject.includes("Ion"))).toHaveLength(0);
    const [afterT24] = await db1.select().from(appointments).where(eq(appointments.id, booked.appointmentId));
    expect(afterT24.reminderT24SentAt).toBeNull();

    await sendDueTeleconsultReminders({ email, push: async () => ({ sent: 0 }) as never });
    const mine = sent.filter((e) => e.practiceId === s.ctx.practiceId);
    expect(mine).toHaveLength(1);
    expect(mine[0].subject).toMatch(/^Teleconsultația începe la/);
    // A second run sends nothing.
    await sendDueTeleconsultReminders({ email, push: async () => ({ sent: 0 }) as never });
    expect(sent.filter((e) => e.practiceId === s.ctx.practiceId)).toHaveLength(1);
  });
});
