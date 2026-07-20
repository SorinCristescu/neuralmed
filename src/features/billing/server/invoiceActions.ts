"use server";

import { z } from "zod";

import { canClinical, canManage, isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { issueInvoice, voidInvoice } from "@/features/billing/server/invoices";
import {
  listInvoices,
  type InvoiceRow,
} from "@/features/billing/server/invoiceViews";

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

export async function issueInvoiceAction(
  input: z.infer<typeof idSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  const ctx = await getPracticeContext();
  if (!canManage(ctx) && !isPhysician(ctx)) return { ok: false, error: "Acces neautorizat." };
  return issueInvoice(ctx.practiceId, parsed.data.invoiceId);
}

export async function voidInvoiceAction(
  input: z.infer<typeof idSchema>,
): Promise<{ ok: boolean; error?: string }> {
  const parsed = idSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Date invalide." };
  const ctx = await getPracticeContext();
  if (!canManage(ctx) && !isPhysician(ctx)) return { ok: false, error: "Acces neautorizat." };
  return voidInvoice(ctx.practiceId, parsed.data.invoiceId);
}

// A convenience predicate the page uses to decide the empty-state copy.
export async function canSeeInvoices(): Promise<boolean> {
  const ctx = await getPracticeContext();
  return canManage(ctx) || canClinical(ctx);
}
