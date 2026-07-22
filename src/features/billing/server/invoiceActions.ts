"use server";

import { z } from "zod";

import { canClinical, canManage, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { issueInvoice, voidInvoice } from "@/features/billing/server/invoices";
import {
  invoiceVisibleTo,
  listInvoices,
  type InvoiceRow,
} from "@/features/billing/server/invoiceViews";
import {
  unbilledConfirmedVisits,
  type UnbilledVisit,
} from "@/features/billing/server/optimization";

// Invoicing request-path actions (TASK-067). Visible to admins (all) and
// physicians (own-appointment subset); issue/void are management actions —
// admins, plus a physician on their own invoices (the list already scopes
// what they can name).

type Fail = { ok: false; error: string };
const FORBIDDEN: Fail = { ok: false, error: "Acces neautorizat." };

function scopeOf(ctx: Awaited<ReturnType<typeof getPracticeContext>>) {
  return { isAdmin: canManage(ctx), physicianId: ctx.memberId };
}

export async function getInvoices(input?: {
  status?: string;
}): Promise<{ ok: true; invoices: InvoiceRow[] } | Fail> {
  const ctx = await getPracticeContext();
  // Billing is a management/clinical-business surface — admins or physicians.
  if (!canManage(ctx) && !isPhysician(ctx)) return FORBIDDEN;
  const rows = await listInvoices(ctx.practiceId, scopeOf(ctx), {
    status: input?.status,
  });
  return { ok: true, invoices: rows };
}

const idSchema = z.object({ invoiceId: z.uuid() });

// Issue/void apply the SAME visibility as the reads — a physician can act
// only on their own-appointment invoices (anti-IDOR; flagged by the commit
// security review). Admin: any practice invoice.
async function authorizeInvoiceWrite(
  invoiceId: string,
): Promise<{ practiceId: string } | null> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx) && !isPhysician(ctx)) return null;
  const visible = await invoiceVisibleTo(ctx.practiceId, scopeOf(ctx), invoiceId);
  return visible ? { practiceId: ctx.practiceId } : null;
}

export async function issueInvoiceAction(
  input: z.infer<typeof idSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  const authorized = await authorizeInvoiceWrite(parsed.data.invoiceId);
  if (!authorized) return { ok: false, error: "Acces neautorizat." };
  return issueInvoice(authorized.practiceId, parsed.data.invoiceId);
}

export async function voidInvoiceAction(
  input: z.infer<typeof idSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  const authorized = await authorizeInvoiceWrite(parsed.data.invoiceId);
  if (!authorized) return { ok: false, error: "Acces neautorizat." };
  return voidInvoice(authorized.practiceId, parsed.data.invoiceId);
}

// A convenience predicate the page uses to decide the empty-state copy.
export async function canSeeInvoices(): Promise<boolean> {
  const ctx = await getPracticeContext();
  return canManage(ctx) || canClinical(ctx);
}

// TASK-092 (🟡 alert-only): confirmed visits with no invoice — surfaced on
// the invoicing page; the action never creates anything.
export async function getUnbilledVisits(): Promise<
  { ok: true; visits: UnbilledVisit[] } | Fail
> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx) && !isPhysician(ctx)) return FORBIDDEN;
  const visits = await unbilledConfirmedVisits(ctx, scopeOf(ctx));
  return { ok: true, visits };
}
