"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import type { SubmitFormState } from "@/features/onboarding/server/invitationActions";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import { submitPortalForm } from "@/features/portal/server/forms";

// A form filled in the portal (ticket #88).
//
// 🔴 The boundary (see declaration-actions.ts): no context from the client.
// The account comes from the verified Clerk session; forms.ts finds the form
// among the account's own open ones, and RLS (0123) checks it again.

const schema = z.object({
  assignmentId: z.uuid(),
  // Validated against the PINNED schema server-side (forms/server/submit).
  values: z.record(z.string(), z.unknown()),
  guardianDeclared: z.boolean().optional(),
});

const MESSAGES: Record<string, string> = {
  invalid: "Formularul nu mai este de completat. Reîncărcați pagina.",
  duplicate: "Acest formular a fost deja completat.",
  validation: "Vă rugăm să verificați câmpurile marcate și să reîncercați.",
  in_office_only: "Acest formular se completează doar la cabinet.",
  guardian_declaration: "Bifați declarația de aparținător ca să semnați consimțământul.",
  unavailable: "Nu am putut înregistra acum. Reîncercați peste câteva momente.",
};

export async function submitMyForm(input: z.input<typeof schema>): Promise<SubmitFormState> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, message: MESSAGES.validation };
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false, message: "Sesiunea a expirat. Autentificați-vă din nou." };
  const result = await submitPortalForm(ctx, parsed.data.assignmentId, parsed.data.values, {
    guardianDeclared: parsed.data.guardianDeclared,
  });
  if (!result.ok) return { ok: false, message: MESSAGES[result.reason] ?? MESSAGES.invalid };
  revalidatePath("/portal", "layout");
  return { ok: true, remaining: result.remaining };
}
