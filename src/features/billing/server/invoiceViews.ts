import "server-only";

import { and, desc, eq, inArray } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { appointments, invoices, practices } from "@/lib/db/tier1/schema";
import type { InvoiceLine } from "@/features/billing/server/invoices";

// Invoice read views (TASK-067). RBAC per reports-and-notifications §2:
// admins see every practice invoice; a physician sees only invoices for their
// OWN appointments. All tier1 — invoices carry no clinical content, and the
// patient is an opaque ref (the UI shows the number/amount, not identity).

export type InvoiceRow = {
  id: string;
  number: string;
  totalCents: number;
  currency: string;
  status: string;
  issuedAt: string | null;
  createdAt: string;
};

// The appointment ids owned by a physician — the visibility filter.
async function ownAppointmentIds(
  practiceId: string,
  physicianId: string,
): Promise<string[]> {
  const rows = await db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.practiceId, practiceId),
        eq(appointments.physicianId, physicianId),
      ),
    );
  return rows.map((r) => r.id);
}

export async function listInvoices(
  practiceId: string,
  scope: { isAdmin: boolean; physicianId: string },
  filter?: { status?: string },
): Promise<InvoiceRow[]> {
  const conds = [eq(invoices.practiceId, practiceId)];
  if (filter?.status) conds.push(eq(invoices.status, filter.status));

  if (!scope.isAdmin) {
    const ids = await ownAppointmentIds(practiceId, scope.physicianId);
    if (ids.length === 0) return [];
    conds.push(inArray(invoices.appointmentId, ids));
  }

  const rows = await db1
    .select({
      id: invoices.id,
      number: invoices.number,
      totalCents: invoices.totalCents,
      currency: invoices.currency,
      status: invoices.status,
      issuedAt: invoices.issuedAt,
      createdAt: invoices.createdAt,
    })
    .from(invoices)
    .where(and(...conds))
    .orderBy(desc(invoices.seq));

  return rows.map((r) => ({
    id: r.id,
    number: r.number,
    totalCents: r.totalCents,
    currency: r.currency,
    status: r.status,
    issuedAt: r.issuedAt ? new Date(r.issuedAt).toISOString() : null,
    createdAt: new Date(r.createdAt).toISOString(),
  }));
}

// Shared visibility predicate — the WRITE path (issue/void) must apply the
// same scope as the read paths, or a physician could act on a colleague's
// invoice by id (IDOR). Admin: any practice invoice; physician: only
// invoices on their own appointments.
export async function invoiceVisibleTo(
  practiceId: string,
  scope: { isAdmin: boolean; physicianId: string },
  invoiceId: string,
): Promise<boolean> {
  const [row] = await db1
    .select({ appointmentId: invoices.appointmentId })
    .from(invoices)
    .where(and(eq(invoices.id, invoiceId), eq(invoices.practiceId, practiceId)))
    .limit(1);
  if (!row) return false;
  if (scope.isAdmin) return true;
  if (!row.appointmentId) return false;
  const [appt] = await db1
    .select({ id: appointments.id })
    .from(appointments)
    .where(
      and(
        eq(appointments.id, row.appointmentId),
        eq(appointments.practiceId, practiceId),
        eq(appointments.physicianId, scope.physicianId),
      ),
    )
    .limit(1);
  return Boolean(appt);
}

export type InvoicePdfData = {
  practiceName: string;
  number: string;
  issuedAt: string | null;
  createdAt: string;
  lines: InvoiceLine[];
  totalCents: number;
  currency: string;
};

// One invoice for the PDF — visibility-checked (admin any; physician own).
export async function getInvoiceForPdf(
  practiceId: string,
  scope: { isAdmin: boolean; physicianId: string },
  invoiceId: string,
): Promise<InvoicePdfData | null> {
  const [row] = await db1
    .select({
      appointmentId: invoices.appointmentId,
      number: invoices.number,
      lines: invoices.lines,
      totalCents: invoices.totalCents,
      currency: invoices.currency,
      issuedAt: invoices.issuedAt,
      createdAt: invoices.createdAt,
      practiceName: practices.name,
    })
    .from(invoices)
    .innerJoin(practices, eq(practices.id, invoices.practiceId))
    .where(and(eq(invoices.id, invoiceId), eq(invoices.practiceId, practiceId)))
    .limit(1);
  if (!row) return null;

  if (!scope.isAdmin) {
    const owned = await ownAppointmentIds(practiceId, scope.physicianId);
    if (!row.appointmentId || !owned.includes(row.appointmentId)) return null;
  }

  return {
    practiceName: row.practiceName,
    number: row.number,
    issuedAt: row.issuedAt ? new Date(row.issuedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
    lines: Array.isArray(row.lines) ? (row.lines as InvoiceLine[]) : [],
    totalCents: row.totalCents,
    currency: row.currency,
  };
}
