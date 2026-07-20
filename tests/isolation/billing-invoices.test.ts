import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  formatInvoiceNumber,
  generateInvoicesForPractice,
  issueInvoice,
  voidInvoice,
} from "@/features/billing/server/invoices";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  appointments,
  invoices,
  members,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";

// TASK-066 (CI-blocking, live DB): the daily job drafts one invoice per
// confirmed-visit appointment, priced from the visit type, with a
// practice-scoped number series — and never double-invoices.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_inv_${suffix}`, name: "Cabinet Invoice", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const [doc] = await db1
    .insert(members)
    .values({ practiceId: practice.id, clerkUserId: `user_${suffix}`, role: "physician", displayName: "Dr. Inv" })
    .returning({ id: members.id });
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30, priceCents: 20000 })
    .returning({ id: visitTypes.id });

  const ctx: PracticeContext = { practiceId: practice.id, memberId: doc.id, isAdmin: false, clinicalRole: "physician" };

  // Two confirmed-visit appointments, spaced so the no-double-booking
  // exclusion constraint (same physician, overlapping range) doesn't fire.
  const mkConfirmed = async (hoursAhead: number) => {
    const patientRef = randomUUID();
    const startsAt = new Date(Date.now() + hoursAhead * 3600_000);
    const [appt] = await db1
      .insert(appointments)
      .values({
        practiceId: practice.id,
        physicianId: doc.id,
        visitTypeId: vt.id,
        patientRef,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 1800_000),
        status: "completed",
        channel: "staff",
      })
      .returning({ id: appointments.id });
    // A confirmed tier2 visit bound to that appointment.
    await runWithPracticeContext(ctx, async (tx) => {
      const pid = randomUUID();
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${pid}, 'Pac Inv', ${practice.id})
      `);
      await tx.execute(sql`
        insert into tier2.visits
          (practice_id, physician_id, patient_id, note_template_version_id,
           appointment_id, status, started_at)
        values (${practice.id}, ${doc.id}, ${pid}, ${randomUUID()},
                ${appt.id}, 'confirmed', now())
      `);
    });
    return appt.id;
  };
  const a1 = await mkConfirmed(2);
  const a2 = await mkConfirmed(6);
  return { practiceId: practice.id, ctx, a1, a2 };
}

const listInvoices = (practiceId: string) =>
  db1
    .select({
      appointmentId: invoices.appointmentId,
      seq: invoices.seq,
      number: invoices.number,
      total: invoices.totalCents,
      status: invoices.status,
      lines: invoices.lines,
    })
    .from(invoices)
    .where(eq(invoices.practiceId, practiceId));

describe("invoice generation (TASK-066)", () => {
  it("formatInvoiceNumber zero-pads the series", () => {
    expect(formatInvoiceNumber(123, 2026)).toBe("2026-000123");
    expect(formatInvoiceNumber(1, 2026)).toBe("2026-000001");
  });

  it("drafts one priced invoice per confirmed appointment, sequential numbers", async () => {
    const s = await seed();
    const res = await generateInvoicesForPractice(s.practiceId, 2026);
    expect(res.created).toBe(2);

    const rows = (await listInvoices(s.practiceId)).sort((a, b) => a.seq - b.seq);
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.seq)).toEqual([1, 2]);
    expect(rows.map((r) => r.number)).toEqual(["2026-000001", "2026-000002"]);
    expect(rows.every((r) => r.total === 20000)).toBe(true);
    expect(rows.every((r) => r.status === "draft")).toBe(true);
    expect((rows[0].lines as { description: string }[])[0].description).toBe(
      "Consultație cardiologie",
    );
  });

  it("is idempotent — a re-run creates nothing new (one invoice per appointment)", async () => {
    const s = await seed();
    await generateInvoicesForPractice(s.practiceId, 2026);
    const again = await generateInvoicesForPractice(s.practiceId, 2026);
    expect(again.created).toBe(0);
    expect(await listInvoices(s.practiceId)).toHaveLength(2);
  });

  it("issue and void follow the lifecycle; a paid invoice can't be voided", async () => {
    const s = await seed();
    await generateInvoicesForPractice(s.practiceId, 2026);
    const [inv] = await listInvoices(s.practiceId);
    const id = (
      await db1
        .select({ id: invoices.id })
        .from(invoices)
        .where(and(eq(invoices.practiceId, s.practiceId), eq(invoices.seq, inv.seq)))
    )[0].id;

    expect(await issueInvoice(s.practiceId, id)).toEqual({ ok: true });
    expect(await issueInvoice(s.practiceId, id)).toEqual({ ok: false }); // not draft anymore
    expect(await voidInvoice(s.practiceId, id)).toEqual({ ok: true }); // issued → void

    // Mark another one paid, then voiding must be refused.
    const others = (await listInvoices(s.practiceId)).filter((r) => r.seq !== inv.seq);
    const paidId = (
      await db1
        .select({ id: invoices.id })
        .from(invoices)
        .where(and(eq(invoices.practiceId, s.practiceId), eq(invoices.seq, others[0].seq)))
    )[0].id;
    await db1.execute(sql`update tier1.invoices set status = 'paid' where id = ${paidId}`);
    expect(await voidInvoice(s.practiceId, paidId)).toEqual({ ok: false });
  });
});
