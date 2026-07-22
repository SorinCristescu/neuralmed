"use server";

import { z } from "zod";

import {
  confirmReferralForContext,
  draftReferralForContext,
  listReferralsForContext,
} from "@/features/documents/server/referral";
import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";

// Referral-letter actions (TASK-088). Physician-only — a letter is a
// clinical act. Same envelope shape as the scribe actions.

type ErrorCode = "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "GONE";
const fail = (code: ErrorCode, message: string) =>
  ({ ok: false as const, error: { code, message } });
const FORBIDDEN = fail("FORBIDDEN", "Doar medicii emit scrisori de trimitere.");

async function requirePhysician(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return isPhysician(ctx) ? ctx : null;
}

const draftSchema = z.object({
  visitId: z.uuid(),
  recipient: z.string().trim().min(2).max(160),
});

export async function draftReferral(input: z.infer<typeof draftSchema>) {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await draftReferralForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return {
    ok: true as const,
    data: { referralId: result.referralId, body: result.body },
  };
}

const confirmSchema = z.object({
  referralId: z.uuid(),
  body: z.string().min(20).max(20_000),
  recipient: z.string().trim().min(2).max(160),
});

export async function confirmReferral(input: z.infer<typeof confirmSchema>) {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", "Scrisoarea trebuie completată înainte de confirmare.");
  }
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await confirmReferralForContext(ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true as const, data: {} };
}

const listSchema = z.object({ visitId: z.uuid() });

export async function listReferrals(input: z.infer<typeof listSchema>) {
  const parsed = listSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const referrals = await listReferralsForContext(ctx, parsed.data);
  return { ok: true as const, data: { referrals } };
}
