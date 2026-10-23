"use server";

import { z } from "zod";

import { submitViaLink } from "@/features/onboarding/server/invitation";

// The only mutation the public form link exposes.
//
// Deliberately thin: no Clerk context (the patient is not signed in — the token
// IS the credential), and no practice id from the caller. Every scoping fact is
// re-derived inside submitViaLink from the invitation row, because a public
// endpoint that accepts a practice or patient id from the request is a way to
// write into someone else's record.

const submitSchema = z.object({
  token: z.string().min(1).max(200),
  assignmentId: z.string().uuid(),
  // The answers are validated against the PINNED template schema server-side
  // (buildFormValuesSchema in forms/server/submit.ts) — not here, where the
  // shape is not yet known.
  values: z.record(z.string(), z.unknown()),
  /** The Aparținător ticked the declaration (#46). */
  guardianDeclared: z.boolean().optional(),
});

export type SubmitFormState =
  | { ok: true; remaining: number }
  | { ok: false; message: string };

const MESSAGES: Record<string, string> = {
  // A resend ROTATES the secret, so an older message's link stops working —
  // name that, instead of sending the patient to the phone for something
  // they can fix by opening the newest message.
  invalid: "Acest link nu este valid. Verificați că l-ați deschis întreg, din mesajul primit de la cabinet.",
  expired: "Acest link a expirat. Vă rugăm să contactați cabinetul.",
  completed: "Toate formularele au fost deja completate.",
  revoked: "Acest link a fost anulat. Vă rugăm să contactați cabinetul.",
  duplicate: "Acest formular a fost deja completat.",
  validation: "Vă rugăm să verificați câmpurile marcate și să reîncercați.",
  in_office_only: "Acest formular se completează doar la cabinet.",
  guardian_declaration: "Bifați declarația de aparținător ca să semnați consimțământul.",
  unavailable: "Nu am putut înregistra acum. Reîncercați peste câteva momente.",
};

export async function submitInvitationForm(input: {
  token: string;
  assignmentId: string;
  values: Record<string, unknown>;
  guardianDeclared?: boolean;
}): Promise<SubmitFormState> {
  const parsed = submitSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: MESSAGES.validation };

  const result = await submitViaLink(
    parsed.data.token,
    parsed.data.assignmentId,
    parsed.data.values,
    { guardianDeclared: parsed.data.guardianDeclared },
  );
  if (result.ok) return { ok: true, remaining: result.remaining };
  return { ok: false, message: MESSAGES[result.reason] ?? MESSAGES.invalid };
}
