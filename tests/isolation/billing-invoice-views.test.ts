import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  getInvoiceForPdf,
  invoiceVisibleTo,
  listInvoices,
} from "@/features/billing/server/invoiceViews";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, members, practices, visitTypes } from "@/lib/db/tier1/schema";

// TASK-067 (CI-blocking, live DB): invoice visibility RBAC — an admin sees
// every practice invoice; a physician sees ONLY invoices for their own
// appointments; a foreign invoice id is invisible to that physician's PDF.

async function seed() {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_iv_${suffix}`, name: "Cabinet IV", specialty: "cardiologie" })
    .returning({ id: practices.id });
  const mkDoc = async () => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr" })
      .returning({ id: members.id });
    return m.id;
  };
  const docA = await mkDoc();
  const docB = await mkDoc();
  const [vt] = await db1
    .insert(visitTypes)
    .values({ practiceId: practice.id, name: "Consult", specialty: "cardiologie", durationMin: 30, priceCents: 15000 })
    .returning({ id: visitTypes.id });

  let seq = 0;
  const mkInvoice = async (physicianId: string, hoursAhead: number) => {
    seq++;
    const startsAt = new Date(Date.now() + hoursAhead * 3600_000);
    const [appt] = await db1
      .insert(appointments)
      .values({
        practiceId: practice.id,
        physicianId,
        visitTypeId: vt.id,
        patientRef: randomUUID(),
        startsAt,
        endsAt: new Date(startsAt.getTime() + 1800_000),
        status: "completed",
        channel: "staff",
      })
      .returning({ id: appointments.id });
    const [inv] = (await db1.execute(sql`
      insert into tier1.invoices
        (practice_id, appointment_id, patient_ref, seq, number, lines, total_cents, currency, status)
      values (${practice.id}, ${appt.id}, ${randomUUID()}, ${seq}, ${"2026-" + String(seq).padStart(6, "0")},
              '[{"code":"CONS","description":"Consult","qty":1,"unit_cents":15000}]'::jsonb,
              15000, 'RON', 'draft')
      returning id
    `)) as unknown as { id: string }[];
    return inv.id;
  };
  const invA = await mkInvoice(docA, 2);
  const invB = await mkInvoice(docB, 6);
  return { practiceId: practice.id, docA, docB, invA, invB };
}

describe("invoice views RBAC (TASK-067)", () => {
  it("admin sees all invoices; a physician sees only their own", async () => {
    const s = await seed();
    const asAdmin = await listInvoices(s.practiceId, { isAdmin: true, physicianId: s.docA });
    expect(asAdmin).toHaveLength(2);

    const asDocA = await listInvoices(s.practiceId, { isAdmin: false, physicianId: s.docA });
    expect(asDocA.map((i) => i.id)).toEqual([s.invA]);

    const asDocB = await listInvoices(s.practiceId, { isAdmin: false, physicianId: s.docB });
    expect(asDocB.map((i) => i.id)).toEqual([s.invB]);
  });

  it("status filter narrows the list", async () => {
    const s = await seed();
    await db1.execute(sql`update tier1.invoices set status = 'issued' where id = ${s.invA}`);
    const issued = await listInvoices(s.practiceId, { isAdmin: true, physicianId: s.docA }, { status: "issued" });
    expect(issued.map((i) => i.id)).toEqual([s.invA]);
  });

  it("write-path visibility: a physician cannot act on a colleague's invoice (anti-IDOR)", async () => {
    const s = await seed();
    const docAScope = { isAdmin: false, physicianId: s.docA };
    expect(await invoiceVisibleTo(s.practiceId, docAScope, s.invA)).toBe(true);
    expect(await invoiceVisibleTo(s.practiceId, docAScope, s.invB)).toBe(false);
    expect(await invoiceVisibleTo(s.practiceId, { isAdmin: true, physicianId: s.docA }, s.invB)).toBe(true);
    expect(await invoiceVisibleTo(s.practiceId, docAScope, randomUUID())).toBe(false);
  });

  it("a physician cannot pull another physician's invoice PDF", async () => {
    const s = await seed();
    // docA's own PDF resolves…
    expect(await getInvoiceForPdf(s.practiceId, { isAdmin: false, physicianId: s.docA }, s.invA)).not.toBeNull();
    // …but docB's invoice is invisible to docA.
    expect(await getInvoiceForPdf(s.practiceId, { isAdmin: false, physicianId: s.docA }, s.invB)).toBeNull();
    // Admin can pull either.
    expect(await getInvoiceForPdf(s.practiceId, { isAdmin: true, physicianId: s.docA }, s.invB)).not.toBeNull();
  });
});
