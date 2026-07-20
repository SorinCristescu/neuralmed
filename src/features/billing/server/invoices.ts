import "server-only";

import { and, eq, inArray, sql } from "drizzle-orm";

import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, invoices, visitTypes } from "@/lib/db/tier1/schema";

// Invoice generation + lifecycle (TASK-066, FR-026). Invoices are tier1
// business rows drafted from CONFIRMED visits: the daily job reads which
// appointments have a confirmed visit (tier2, system context — the only
// tier2 touch, and only to learn WHICH appointments), then builds tier1
// invoices from the appointment's visit-type pricing. One invoice per
// appointment (a UNIQUE(appointment_id) backstop). Issue/void is the
// lifecycle; nothing is ever deleted.

export type InvoiceLine = {
  code: string;
  description: string;
  qty: number;
  unit_cents: number;
};

// Format a practice-scoped sequence into a human number: '2026-000123'.
export function formatInvoiceNumber(seq: number, year: number): string {
  return `${year}-${String(seq).padStart(6, "0")}`;
}

// The appointment ids that HAVE a confirmed visit (tier2 read, system ctx).
async function confirmedAppointmentIds(practiceId: string): Promise<string[]> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "visit.read", resourceTable: "tier2.visits" },
    async (tx) =>
      (await tx.execute(sql`
        select distinct appointment_id from tier2.visits
        where status = 'confirmed' and appointment_id is not null
      `)) as unknown as { appointment_id: string }[],
  );
  return rows.map((r) => r.appointment_id);
}

export type GenerateResult = { created: number };

// Draft an invoice for every confirmed-visit appointment that doesn't have
// one yet. `year` is injected (Inngest passes the run date) so the function
// stays deterministic and testable. Practice-scoped, all-or-nothing per row.
export async function generateInvoicesForPractice(
  practiceId: string,
  year: number,
): Promise<GenerateResult> {
  const appointmentIds = await confirmedAppointmentIds(practiceId);
  if (appointmentIds.length === 0) return { created: 0 };

  // Which of those still lack an invoice, with their pricing (tier1 join).
  const candidates = await db1
    .select({
      appointmentId: appointments.id,
      patientRef: appointments.patientRef,
      visitTypeName: visitTypes.name,
      priceCents: visitTypes.priceCents,
    })
    .from(appointments)
    .innerJoin(visitTypes, eq(visitTypes.id, appointments.visitTypeId))
    .where(
      and(
        eq(appointments.practiceId, practiceId),
        inArray(appointments.id, appointmentIds),
      ),
    );

  const alreadyInvoiced = new Set(
    (
      await db1
        .select({ appointmentId: invoices.appointmentId })
        .from(invoices)
        .where(eq(invoices.practiceId, practiceId))
    )
      .map((r) => r.appointmentId)
      .filter((a): a is string => a !== null),
  );

  let created = 0;
  for (const c of candidates) {
    if (alreadyInvoiced.has(c.appointmentId)) continue;
    const line: InvoiceLine = {
      code: "CONS",
      description: c.visitTypeName,
      qty: 1,
      unit_cents: c.priceCents,
    };
    try {
      // Allocate the next practice-scoped seq and insert atomically. The
      // UNIQUE(practice_id, seq) + UNIQUE(appointment_id) constraints make a
      // concurrent double-run collide (caught below) rather than duplicate.
      await db1.transaction(async (tx) => {
        const [{ next }] = (await tx.execute(sql`
          select coalesce(max(seq), 0) + 1 as next
          from tier1.invoices where practice_id = ${practiceId}
        `)) as unknown as { next: number }[];
        await tx.execute(sql`
          insert into tier1.invoices
            (practice_id, appointment_id, patient_ref, seq, number, lines,
             total_cents, currency, status)
          values (${practiceId}, ${c.appointmentId}, ${c.patientRef}, ${next},
                  ${formatInvoiceNumber(next, year)},
                  ${JSON.stringify([line])}::jsonb, ${c.priceCents}, 'RON', 'draft')
        `);
      });
      created++;
    } catch (err) {
      // Unique violation (already invoiced by a racing run) → skip, not fatal.
      console.warn(
        `[invoices] skip appointment ${c.appointmentId}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return { created };
}

// Issue a draft (→ 'issued', stamps issued_at). Idempotent, first-wins.
export async function issueInvoice(
  practiceId: string,
  invoiceId: string,
): Promise<{ ok: boolean }> {
  const rows = (await db1.execute(sql`
    update tier1.invoices set status = 'issued', issued_at = now()
    where id = ${invoiceId} and practice_id = ${practiceId} and status = 'draft'
    returning id
  `)) as unknown as { id: string }[];
  return { ok: rows.length > 0 };
}

// Void an invoice unless already paid. Never deletes.
export async function voidInvoice(
  practiceId: string,
  invoiceId: string,
): Promise<{ ok: boolean }> {
  const rows = (await db1.execute(sql`
    update tier1.invoices set status = 'void'
    where id = ${invoiceId} and practice_id = ${practiceId}
      and status in ('draft', 'issued')
    returning id
  `)) as unknown as { id: string }[];
  return { ok: rows.length > 0 };
}
