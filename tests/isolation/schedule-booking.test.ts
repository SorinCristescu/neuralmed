import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  memberAvailability,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import {
  bookAppointmentForContext,
  cancelAppointmentForContext,
  confirmAppointmentForContext,
  listCalendarDataForContext,
  rescheduleAppointmentForContext,
} from "@/features/schedule/server/appointments";

// TASK-047 (CI-blocking, live DB): booking with patient resolution (unknown
// phone → tier2 stub with the practice as registrar), channel provenance,
// double-booking CONFLICT with alternatives, reschedule + cancel, and the
// calendar read resolving patient names through RLS.

async function seedClinic() {
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_book_${randomUUID().slice(0, 12)}`,
      name: "Cabinet Booking",
      specialty: "cardiologie",
    })
    .returning({ id: practices.id });
  const practiceId = practice.id;

  const [doc] = await db1
    .insert(members)
    .values({
      practiceId,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Booking",
      specialty: "cardiologie",
    })
    .returning({ id: members.id });

  const [assistant] = await db1
    .insert(members)
    .values({
      practiceId,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "assistant",
      displayName: "Asistenta Booking",
    })
    .returning({ id: members.id });

  const [vt] = await db1
    .insert(visitTypes)
    .values({
      practiceId,
      name: "Consultație",
      specialty: "cardiologie",
      durationMin: 30,
    })
    .returning({ id: visitTypes.id });

  for (let weekday = 0; weekday < 7; weekday++) {
    await db1.insert(memberAvailability).values({
      practiceId,
      memberId: doc.id,
      weekday,
      startTime: "09:00",
      endTime: "17:00",
    });
  }

  // The calendar is worked by assistants too — book as the assistant.
  const ctx: PracticeContext = {
    practiceId,
    memberId: assistant.id,
    isAdmin: false,
    clinicalRole: "assistant",
  };
  return { ctx, practiceId, physicianId: doc.id, visitTypeId: vt.id };
}

const TOMORROW_10 = (() => {
  const d = new Date(Date.now() + 24 * 3600_000);
  d.setHours(10, 0, 0, 0);
  return d;
})();

describe("schedule booking (patient resolution + provenance)", () => {
  it("unknown phone → tier2 patient stub (registrar = practice) + appointment with patient_ref", async () => {
    const { ctx, practiceId, physicianId, visitTypeId } = await seedClinic();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    const result = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "Maria Nouă", phone },
      channel: "staff",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    // tier1 appointment row carries the opaque ref + channel provenance.
    const [appt] = (await db1.execute(sql`
      select patient_ref, channel, starts_at, ends_at
      from tier1.appointments where id = ${result.appointmentId}
    `)) as unknown as {
      patient_ref: string;
      channel: string;
      starts_at: Date;
      ends_at: Date;
    }[];
    expect(appt.channel).toBe("staff");
    expect(
      new Date(appt.ends_at).getTime() - new Date(appt.starts_at).getTime(),
    ).toBe(30 * 60_000);

    // The stub is a REAL tier2 patient registered by this practice, visible
    // through RLS (registrar clause) with the normalized phone.
    await runWithPracticeContext(ctx, async (tx) => {
      const rows = (await tx.execute(sql`
        select full_name, phone, created_by_practice_id
        from tier2.patients where id = ${appt.patient_ref}
      `)) as unknown as {
        full_name: string;
        phone: string;
        created_by_practice_id: string;
      }[];
      expect(rows).toHaveLength(1);
      expect(rows[0].full_name).toBe("Maria Nouă");
      expect(rows[0].phone).toBe(phone);
      expect(rows[0].created_by_practice_id).toBe(practiceId);
    });
  });

  // Spec #1, D2: the phone AND the name decide; the phone alone never does.
  it("the same person on a known phone reuses the patient (no duplicate stub)", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    const first = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "Ion Vechi", phone },
      channel: "staff",
    });
    expect(first.ok).toBe(true);
    const later = new Date(TOMORROW_10.getTime() + 2 * 3600_000);
    const second = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: later,
      // Same phone, the name in another order and without diacritics.
      patient: { name: "Vechi Ion", phone: phone.replace("+40", "+40 ") },
      channel: "staff",
    });
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    const refs = (await db1.execute(sql`
      select patient_ref from tier1.appointments
      where id in (${first.appointmentId}, ${second.appointmentId})
    `)) as unknown as { patient_ref: string }[];
    expect(refs[0].patient_ref).toBe(refs[1].patient_ref);
  });

  it("double-booking returns CONFLICT with alternative slots", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const phone1 = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const phone2 = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    const winner = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "Primul", phone: phone1 },
      channel: "staff",
    });
    expect(winner.ok).toBe(true);

    const loser = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(TOMORROW_10.getTime() + 15 * 60_000), // overlaps
      patient: { name: "Al Doilea", phone: phone2 },
      channel: "staff",
    });
    expect(loser.ok).toBe(false);
    if (loser.ok) return;
    expect(loser.error.code).toBe("CONFLICT");
    expect(loser.error.alternatives?.length).toBeGreaterThan(0);
    // Every alternative is genuinely free (not the taken interval).
    for (const alt of loser.error.alternatives ?? []) {
      expect(
        new Date(alt.startsAt).getTime() >=
          TOMORROW_10.getTime() + 30 * 60_000 ||
          new Date(alt.endsAt).getTime() <= TOMORROW_10.getTime(),
      ).toBe(true);
    }
  });

  it("reschedule moves the window; cancel frees it; both practice-scoped", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "Mutatul", phone },
      channel: "staff",
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    const newStart = new Date(TOMORROW_10.getTime() + 3 * 3600_000);
    const moved = await rescheduleAppointmentForContext(ctx, {
      appointmentId: booked.appointmentId,
      startsAt: newStart,
    });
    expect(moved.ok).toBe(true);

    // The move is recorded (0079), so the calendar can count it.
    const [afterMove] = await db1
      .select({ count: appointments.rescheduleCount, at: appointments.rescheduledAt })
      .from(appointments)
      .where(eq(appointments.id, booked.appointmentId));
    expect(afterMove.count).toBe(1);
    expect(afterMove.at).toBeTruthy();

    // A foreign practice can't touch it.
    const stranger: PracticeContext = {
      practiceId: randomUUID(),
      memberId: randomUUID(),
      isAdmin: false,
      clinicalRole: "assistant",
    };
    const foreign = await rescheduleAppointmentForContext(stranger, {
      appointmentId: booked.appointmentId,
      startsAt: TOMORROW_10,
    });
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) expect(foreign.error.code).toBe("GONE");

    const cancelled = await cancelAppointmentForContext(ctx, {
      appointmentId: booked.appointmentId,
    });
    expect(cancelled.ok).toBe(true);

    // The original 10:00 window is bookable again after the move+cancel.
    const again = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "Următorul", phone },
      channel: "staff",
    });
    expect(again.ok).toBe(true);
  });

  it("listCalendarData returns the appointment with the patient's name", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "Vasile Calendar", phone },
      channel: "staff",
    });
    expect(booked.ok).toBe(true);

    const from = new Date(TOMORROW_10.getTime() - 24 * 3600_000);
    const to = new Date(TOMORROW_10.getTime() + 24 * 3600_000);
    const data = await listCalendarDataForContext(ctx, { from, to });
    expect(data.ok).toBe(true);
    if (!data.ok) return;

    const appt = data.appointments.find(
      (a) => booked.ok && a.id === booked.appointmentId,
    );
    expect(appt).toBeTruthy();
    expect(appt?.patientName).toBe("Vasile Calendar");
    expect(appt?.physician.name).toBe("Dr. Booking");
    expect(appt?.visitTypeName).toBe("Consultație");
    expect(appt?.channel).toBe("staff");
    expect(appt?.patientPhone).toBe(phone);

    // A cancelled appointment disappears from the calendar read.
    if (booked.ok) {
      await cancelAppointmentForContext(ctx, {
        appointmentId: booked.appointmentId,
      });
      const after = await listCalendarDataForContext(ctx, { from, to });
      expect(
        after.ok &&
          !after.appointments.some((a) => a.id === booked.appointmentId),
      ).toBe(true);
      // …but is still reported for the header's "anulate" count.
      expect(
        after.ok && after.cancelled.some((c) => c.id === booked.appointmentId),
      ).toBe(true);
    }
  });

  it("a no_show appointment is frozen — the server refuses to reschedule it", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "Absent", phone },
      channel: "staff",
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;

    // The patient didn't show — a historical record, not a movable slot.
    await db1.execute(sql`
      update tier1.appointments set status = 'no_show'
      where id = ${booked.appointmentId}
    `);

    const moved = await rescheduleAppointmentForContext(ctx, {
      appointmentId: booked.appointmentId,
      startsAt: new Date(TOMORROW_10.getTime() + 3 * 3600_000),
    });
    expect(moved.ok).toBe(false);
    if (!moved.ok) expect(moved.error.code).toBe("CONFLICT");
  });

  it("concurrent bookings of the same new person create ONE patient", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    // Two staff book the same new number at once, in distinct non-overlapping
    // slots. resolvePatient's advisory lock must serialize stub creation so
    // the second booking reuses the first's stub instead of duplicating it.
    const [a, b] = await Promise.all([
      bookAppointmentForContext(ctx, {
        visitTypeId,
        physicianId,
        startsAt: TOMORROW_10,
        patient: { name: "Ana Geamăn", phone },
        channel: "staff",
      }),
      bookAppointmentForContext(ctx, {
        visitTypeId,
        physicianId,
        startsAt: new Date(TOMORROW_10.getTime() + 2 * 3600_000),
        patient: { name: "Ana Geamăn", phone },
        channel: "staff",
      }),
    ]);
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;

    const refs = (await db1.execute(sql`
      select patient_ref from tier1.appointments
      where id in (${a.appointmentId}, ${b.appointmentId})
    `)) as unknown as { patient_ref: string }[];
    expect(refs[0].patient_ref).toBe(refs[1].patient_ref);

    // Exactly one tier2 stub exists for that phone.
    await runWithPracticeContext(ctx, async (tx) => {
      const rows = (await tx.execute(sql`
        select id from tier2.patients where phone = ${phone}
      `)) as unknown as { id: string }[];
      expect(rows).toHaveLength(1);
    });
  });

  // Spec #1, D3: one phone format. Whatever spelling the front desk types,
  // the record holds E.164, and every spelling finds the same patient.
  it("stores a typed national number as E.164 and finds it under any spelling", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const tail = String(Math.floor(Math.random() * 1e8)).padStart(8, "0");
    const e164 = `+407${tail}`;
    const national = `07${tail.slice(0, 2)} ${tail.slice(2, 5)} ${tail.slice(5)}`;

    const first = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 40 * 86_400_000),
      patient: { name: "Dana Format", phone: national },
      channel: "staff",
    });
    expect(first.ok).toBe(true);
    const second = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 41 * 86_400_000),
      patient: { name: "Dana Format", phone: `0040${national.slice(1)}` },
      channel: "staff",
    });
    expect(second.ok).toBe(true);

    await runWithPracticeContext(ctx, async (tx) => {
      const rows = (await tx.execute(sql`
        select phone from tier2.patients where phone like ${"%" + tail}
      `)) as unknown as { phone: string }[];
      expect(rows).toEqual([{ phone: e164 }]);
    });
  });

  it("stores a landline as E.164 and refuses a number it cannot dial", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const tail = String(Math.floor(Math.random() * 1e7)).padStart(7, "0");
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 42 * 86_400_000),
      patient: { name: "Fix Bucuresti", phone: `021 ${tail}` },
      channel: "staff",
    });
    expect(booked.ok).toBe(true);
    await runWithPracticeContext(ctx, async (tx) => {
      const rows = (await tx.execute(sql`
        select phone from tier2.patients where full_name = 'Fix Bucuresti'
      `)) as unknown as { phone: string }[];
      expect(rows.map((r) => r.phone)).toEqual([`+4021${tail}`]);
    });

    const refused = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: new Date(Date.now() + 43 * 86_400_000),
      patient: { name: "Fara Prefix", phone: "4915112345678" },
      channel: "staff",
    });
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.error.code).toBe("VALIDATION");
  });

  it("rejects a physician from another practice and an unknown visit type", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const other = await seedClinic();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;

    // Foreign physician id with OUR visit type → refused.
    const crossDoc = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId: other.physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "X", phone },
      channel: "staff",
    });
    expect(crossDoc.ok).toBe(false);

    // Foreign visit type with OUR physician → refused.
    const crossVt = await bookAppointmentForContext(ctx, {
      visitTypeId: other.visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "X", phone },
      channel: "staff",
    });
    expect(crossVt.ok).toBe(false);
  });

  it("reception confirms a booked appointment; anything else is not regressed", async () => {
    const { ctx, physicianId, visitTypeId } = await seedClinic();
    const phone = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
    const booked = await bookAppointmentForContext(ctx, {
      visitTypeId,
      physicianId,
      startsAt: TOMORROW_10,
      patient: { name: "Ana Confirmare", phone },
      channel: "staff",
    });
    expect(booked.ok).toBe(true);
    if (!booked.ok) return;
    const appointmentId = booked.appointmentId;

    const first = await confirmAppointmentForContext(ctx, { appointmentId });
    expect(first).toEqual({ ok: true, changed: true });
    const [row] = await db1
      .select({ status: appointments.status })
      .from(appointments)
      .where(eq(appointments.id, appointmentId));
    expect(row.status).toBe("confirmed");

    // A second click is a no-op, not an error.
    expect(await confirmAppointmentForContext(ctx, { appointmentId })).toEqual({
      ok: true,
      changed: false,
    });

    // A cancelled appointment cannot be brought back by "confirm".
    await cancelAppointmentForContext(ctx, { appointmentId });
    const late = await confirmAppointmentForContext(ctx, { appointmentId });
    expect(late.ok).toBe(false);

    // Another practice cannot confirm it.
    const foreign = await confirmAppointmentForContext(
      { ...ctx, practiceId: randomUUID() },
      { appointmentId },
    );
    expect(foreign.ok).toBe(false);
  });
});
