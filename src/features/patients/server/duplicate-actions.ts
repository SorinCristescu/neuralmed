"use server";

import { z } from "zod";

import { flagPair, rejectPair } from "@/features/patients/server/duplicates";
import { canSchedule } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";

// Posibil duplicat from the Fișă (spec #1, D14–D15). Every working member
// flags and rejects, reception included (user story 56): flagging decides
// nothing, Unirea fișelor (#13) stays with Personalul clinic.

type Failure = { ok: false; error: { code: "FORBIDDEN" | "VALIDATION" | "GONE"; message: string } };
const fail = (code: Failure["error"]["code"], message: string): Failure => ({ ok: false, error: { code, message } });

const FORBIDDEN = fail("FORBIDDEN", "Rolul dumneavoastră nu are acces la pacienți.");

const flagSchema = z.object({ patientId: z.uuid(), otherId: z.uuid() });

/** Flag two patients of the cabinet as a Posibil duplicat. */
export async function flagDuplicate(input: z.infer<typeof flagSchema>): Promise<{ ok: true } | Failure> {
  const parsed = flagSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Identificator invalid.");
  const { patientId, otherId } = parsed.data;
  if (patientId === otherId) return fail("VALIDATION", "Alegeți alt pacient decât cel din fișă.");
  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return FORBIDDEN;
  const done = await flagPair(ctx, patientId, otherId);
  return done === "flagged" ? { ok: true } : fail("GONE", "Pacientul nu există sau nu este al cabinetului.");
}

const rejectSchema = z.object({ pairId: z.uuid() });

/** «Nu sunt aceeași persoană»: the pair is never proposed again. */
export async function rejectDuplicate(input: z.infer<typeof rejectSchema>): Promise<{ ok: true } | Failure> {
  const parsed = rejectSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Identificator invalid.");
  const ctx = await getPracticeContext();
  if (!canSchedule(ctx)) return FORBIDDEN;
  const done = await rejectPair(ctx, parsed.data.pairId);
  return done === "rejected" ? { ok: true } : fail("GONE", "Semnalarea a fost deja rezolvată.");
}
