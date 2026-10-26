import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// Ticket #80 (0119, ADR-0002): 'whatsapp' stays on the rows written before
// WhatsApp went, but no new row may carry it. An old row stays updatable: an
// old WhatsApp booking can still be marked completed.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_nowa_${suffix}`, name: "Cabinet Fără WhatsApp", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({
      practiceId: practice.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Istoric",
    })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 10000 })
    .returning({ id: visitTypes.id });
  return { practiceId: practice.id, physicianId: doc.id, visitTypeId: vt.id };
}

function appointment(s: Awaited<ReturnType<typeof seed>>, hoursAhead: number) {
  const startsAt = new Date(Date.now() + hoursAhead * 3_600_000);
  return {
    practiceId: s.practiceId,
    physicianId: s.physicianId,
    visitTypeId: s.visitTypeId,
    patientRef: randomUUID(),
    startsAt,
    endsAt: new Date(startsAt.getTime() + 1_800_000),
    status: "booked",
  };
}

/** The error's messages, its causes' included (drizzle wraps the Postgres error). */
function errorChain(err: unknown): string {
  const parts: string[] = [];
  let e: unknown = err;
  while (e) {
    parts.push(e instanceof Error ? e.message : String(e));
    const constraint = (e as { constraint_name?: string }).constraint_name;
    if (constraint) parts.push(constraint);
    e = e instanceof Error ? e.cause : undefined;
  }
  return parts.join(" | ");
}

describe("no new 'whatsapp' rows (0119)", () => {
  it("refuses a new appointment on the WhatsApp channel", async () => {
    const s = await seed();
    const err = await db1
      .insert(appointments)
      // A row created after the cutoff, whatever the day the suite runs on.
      .values({ ...appointment(s, 2), channel: "whatsapp", createdAt: new Date("2026-11-01T09:00:00Z") })
      .then(() => null, (e: unknown) => e);
    expect(errorChain(err)).toMatch(/appointments_no_new_whatsapp/);
  });

  it("keeps an old WhatsApp appointment readable and updatable", async () => {
    const s = await seed();
    const [old] = await db1
      .insert(appointments)
      .values({ ...appointment(s, 4), channel: "whatsapp", createdAt: new Date("2026-10-01T09:00:00Z") })
      .returning({ id: appointments.id });
    await db1.update(appointments).set({ status: "completed" }).where(eq(appointments.id, old.id));
    const [row] = await db1
      .select({ channel: appointments.channel, status: appointments.status })
      .from(appointments)
      .where(eq(appointments.id, old.id));
    expect(row).toEqual({ channel: "whatsapp", status: "completed" });
  });

  it("still books on the phone channel", async () => {
    const s = await seed();
    const [row] = await db1
      .insert(appointments)
      .values({ ...appointment(s, 6), channel: "phone_ai" })
      .returning({ channel: appointments.channel });
    expect(row.channel).toBe("phone_ai");
  });
});
