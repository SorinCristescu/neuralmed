"use server";

import { z } from "zod";

import { isPhysician } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

import {
  getSubmissionForContext,
  startInsuranceCheckForContext,
  startReferralCheckForContext,
} from "./calls";

// Patient page → CNAS card. Identity from the session; all rules in calls.ts.

const uuid = z.uuid();

export async function checkInsurance(patientId: string) {
  if (!uuid.safeParse(patientId).success) {
    return { ok: false as const, code: "invalid_request" as const, error: "Pacient invalid." };
  }
  return startInsuranceCheckForContext(await getPracticeContext(), { patientId });
}

const referralSchema = z.object({
  patientId: z.uuid(),
  kind: z.enum(["clinic", "lab"]),
  serial: z.string().max(20),
  number: z.string().max(20),
  stencil: z.string().max(10),
});

export async function checkReferral(input: z.infer<typeof referralSchema>) {
  const parsed = referralSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, code: "invalid_request" as const, error: "Date bilet invalide." };
  }
  return startReferralCheckForContext(await getPracticeContext(), parsed.data);
}

export async function getCnasSubmission(submissionId: string) {
  if (!uuid.safeParse(submissionId).success) return null;
  // A CNAS submission carries the referral (clinical): physicians only,
  // checked here and not left to RLS alone (spec #1, D19).
  const ctx = await getPracticeContext();
  if (!isPhysician(ctx)) return null;
  return getSubmissionForContext(ctx, submissionId);
}
