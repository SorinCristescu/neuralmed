"use server";

import { z } from "zod";

import { confirmAllergyForContext } from "@/features/patients/server/allergies";
import {
  confirmDeclarationForContext,
  reviewProposalForContext,
} from "@/features/patients/server/declarations-review";
import { canSchedule, isPhysician, NO_ROLE_YET } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";

// Staff review actions for patient declarations (W10 UI, plan phase C2).
//
// Confirming a declaration promotes it into the record the practice stands
// behind: physician-only. A Propunere de modificare of Datele de identitate
// is decided by any working member, Recepția included; a clinical one only by
// the physician (spec #1, D12) — reviewProposalForContext checks per proposal.

type ErrorCode = "FORBIDDEN" | "VALIDATION" | "GONE" | "CONFLICT";
export type ReviewActionResult =
  | { ok: true; applied?: number }
  | { ok: false; error: { code: ErrorCode; message: string } };

const fail = (code: ErrorCode, message: string): ReviewActionResult => ({
  ok: false,
  error: { code, message },
});
const FORBIDDEN = fail(
  "FORBIDDEN",
  "Doar medicii confirmă declarațiile pacienților.",
);

async function requirePhysician(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return isPhysician(ctx) ? ctx : null;
}

const proposalSchema = z.object({
  proposalId: z.uuid(),
  decision: z.enum(["accepted", "rejected"]),
  note: z.string().trim().max(2_000).optional(),
});

/**
 * 🔴 A rejection must carry a reason — enforced here AND by the 0070 CHECK.
 * "Rejected" with no reason is indistinguishable from "ignored" to the patient
 * who asked, and they are told the outcome.
 */
export async function reviewProposal(
  input: z.infer<typeof proposalSchema>,
): Promise<ReviewActionResult> {
  const parsed = proposalSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return fail("FORBIDDEN", NO_ROLE_YET);

  const result = await reviewProposalForContext(ctx, parsed.data);
  return result.ok ? { ok: true, applied: result.applied ?? 0 } : fail(result.code, result.error);
}

const confirmSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["allergy", "medication", "history"]),
});

/**
 * Confirm one patient-declared item.
 *
 * ⚠️ Allergies route through confirmAllergyForContext (W3) rather than a
 * generic UPDATE — that function is where the allergy confirmation rules live,
 * and duplicating them here is how the two would drift.
 */
export async function confirmDeclaration(
  input: z.infer<typeof confirmSchema>,
): Promise<ReviewActionResult> {
  const parsed = confirmSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  if (parsed.data.kind === "allergy") {
    const result = await confirmAllergyForContext(ctx, parsed.data.id);
    return result.ok
      ? { ok: true }
      : fail("GONE", "Alergia nu mai poate fi confirmată.");
  }

  const result = await confirmDeclarationForContext(ctx, {
    id: parsed.data.id,
    kind: parsed.data.kind,
  });
  return result.ok ? { ok: true } : fail("GONE", result.error);
}
