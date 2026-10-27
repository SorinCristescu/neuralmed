"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { confirmPortalIdentity, type ConfirmResult } from "@/features/patients/server/account-link";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import { answerLinkQuestions } from "@/features/portal/server/link-answers";

// The portal's «Cine sunteți?» (spec #1, D13). The verified contact comes
// from Clerk, never from the form; the form only says which record of the
// family this person is.

const schema = z.object({
  fullName: z.string().trim().min(3).max(120),
  dateOfBirth: z.iso.date(),
});

export async function confirmMyIdentity(
  input: z.infer<typeof schema>,
): Promise<ConfirmResult | { kind: "invalid" }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { kind: "invalid" };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { kind: "none" };
  return confirmPortalIdentity(ctx, parsed.data);
}

// „Cine sunt acești pacienți?” (ticket #83): the account's answers for the
// people on its email. The keys name records that answerLinkQuestions re-reads
// under the verified context, so a forged key matches nothing.

const answersSchema = z.object({
  answers: z
    .array(z.object({ key: z.string().min(1).max(2000), answer: z.enum(["self", "care", "unknown"]) }))
    .min(1)
    .max(20),
});

export async function submitLinkAnswers(
  input: z.infer<typeof answersSchema>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const parsed = answersSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Alegeți un răspuns pentru fiecare persoană." };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false, error: "Sesiune expirată. Reconectați-vă." };
  const result = await answerLinkQuestions(ctx, parsed.data.answers);
  if (result.ok) revalidatePath("/portal");
  return result;
}
