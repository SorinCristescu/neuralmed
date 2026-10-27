"use server";

import { z } from "zod";

import {
  declareAllergy,
  declareHistoryItem,
  declareMedication,
  declareSupplement,
  grantConsent,
  proposeUpdate,
  revokeConsent,
} from "@/features/portal/server/declarations";
import {
  listPortalPractices,
  patientIsAtPractice,
  type PortalPractice,
} from "@/features/portal/server/practices";
import { portalContextFromClerk } from "@/features/portal/server/actions";
import type { PatientPortalContext } from "@/lib/db/session";

// Portal declaration actions (W10 UI, plan phase C).
//
// 🔴 WHY THIS FILE EXISTS AT ALL — AND WHY declarations.ts MUST NEVER GET
// `"use server"`.
//
// Every function in features/portal/server/declarations.ts takes a
// `PatientPortalContext` as its FIRST PARAMETER. Marking that file `"use
// server"` would export each of them as a POST endpoint whose caller supplies
// its own authorization context — i.e. anyone could post
// `{ clerkUserId: "<someone else>" }` and write to that person's record. Total
// bypass. The same is true of portal/server/actions.ts, which is
// `import "server-only"` deliberately; neither is a file to "fix".
//
// So the boundary is here: every export below takes NO context, derives it
// from the verified Clerk session via portalContextFromClerk(), and passes it
// inward. A client cannot name whose record it is writing to.
//
// 🔴 AND EVERY WRITE VALIDATES THE PRACTICE. The 0070 portal INSERT policies
// scope by PATIENT, not by practice — see practices.ts for what that would
// otherwise allow (injecting a declaration into an unrelated practice, and
// manufacturing visibility of oneself by granting them a consent).

type ErrorCode = "FORBIDDEN" | "VALIDATION" | "GONE";

/**
 * ⚠️ EXPLICIT, not inferred. A `"use server"` export is a public POST endpoint
 * and its type is the contract a client narrows on; leaving it to inference
 * produced a union the caller could not discriminate. Naming it also means a
 * new action cannot accidentally widen the envelope.
 */
export type DeclarationResult =
  | { ok: true }
  | { ok: false; error: { code: ErrorCode; message: string } };

const fail = (code: ErrorCode, message: string): DeclarationResult =>
  ({ ok: false, error: { code, message } });

const UNAUTHENTICATED = fail(
  "FORBIDDEN",
  "Sesiune expirată. Reconectați-vă pentru a continua.",
) as Extract<DeclarationResult, { ok: false }>;
// Deliberately identical to the "unknown practice" answer: a patient probing
// practice ids must not be able to tell "not yours" from "does not exist".
const NOT_YOURS: Extract<DeclarationResult, { ok: false }> = fail(
  "GONE",
  "Cabinetul nu a fost găsit.",
) as Extract<DeclarationResult, { ok: false }>;

/**
 * Resolve the caller and check the practice is theirs.
 *
 * ⚠️ A DISCRIMINATED UNION on `ok`, not `{error} | {ctx}`. The latter shape
 * makes `auth.error` type `DeclarationResult | undefined` at every call site,
 * which silently defeats the caller's own narrowing — the failure mode that
 * first surfaced here as "result is possibly undefined" three layers away.
 */
async function requirePatientAt(
  practiceId: string,
  patientId?: string,
): Promise<
  | { ok: true; ctx: PatientPortalContext }
  | { ok: false; failure: DeclarationResult }
> {
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false, failure: UNAUTHENTICATED };
  // The Pacient must be the account's (holder or Persoană în grijă) and the
  // practice one that Pacient attends; either miss answers the same GONE.
  if (!(await patientIsAtPractice(ctx, practiceId, patientId))) {
    return { ok: false, failure: NOT_YOURS };
  }
  return { ok: true, ctx };
}

/** The practices this patient may declare to — drives the picker. */
export async function getPortalPractices(): Promise<
  | { ok: true; practices: PortalPractice[] }
  | { ok: false; error: { code: ErrorCode; message: string } }
> {
  const ctx = await portalContextFromClerk();
  if (!ctx) return { ok: false, error: UNAUTHENTICATED.error };
  return { ok: true, practices: await listPortalPractices(ctx) };
}

// ---------------------------------------------------------------------------
// Declarations
// ---------------------------------------------------------------------------

const allergySchema = z.object({
  practiceId: z.uuid(),
  /** A Persoană în grijă of the account (#82); the holder when absent. */
  patientId: z.uuid().optional(),
  selection: z.string().trim().min(1).max(200),
  // No `label` — it is resolved server-side from the terminology, so a client
  // cannot mislabel a code (declarations.ts → labelForCode).
  reaction: z.string().trim().max(300).optional(),
});

/**
 * 🔴 The highest-consequence write a patient can make here: the row reaches
 * the prescribing surface IMMEDIATELY, before any physician sees it (§10.3's
 * one deliberate exception — safety signals are not gated behind
 * confirmation). That is why it is a direct write and not a proposal.
 */
export async function submitAllergy(input: z.infer<typeof allergySchema>): Promise<DeclarationResult> {
  const parsed = allergySchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Selectați un alergen.");
  const auth = await requirePatientAt(parsed.data.practiceId, parsed.data.patientId);
  if (!auth.ok) return auth.failure;

  const result = await declareAllergy(auth.ctx, {
    patientId: parsed.data.patientId,
    practiceId: parsed.data.practiceId,
    selection: parsed.data.selection,
    reaction: parsed.data.reaction ?? null,
  });
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true };
}

const medicationSchema = z.object({
  practiceId: z.uuid(),
  /** A Persoană în grijă of the account (#82); the holder when absent. */
  patientId: z.uuid().optional(),
  name: z.string().trim().min(1).max(200),
  dose: z.string().trim().max(120).optional(),
  frequency: z.string().trim().max(120).optional(),
});

export async function submitMedication(input: z.infer<typeof medicationSchema>): Promise<DeclarationResult> {
  const parsed = medicationSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Denumirea este obligatorie.");
  const auth = await requirePatientAt(parsed.data.practiceId, parsed.data.patientId);
  if (!auth.ok) return auth.failure;

  const result = await declareMedication(auth.ctx, {
    patientId: parsed.data.patientId,
    practiceId: parsed.data.practiceId,
    name: parsed.data.name,
    dose: parsed.data.dose ?? null,
    frequency: parsed.data.frequency ?? null,
  });
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true };
}

const supplementSchema = z.object({
  practiceId: z.uuid(),
  /** A Persoană în grijă of the account (#82); the holder when absent. */
  patientId: z.uuid().optional(),
  name: z.string().trim().min(1).max(200),
  dose: z.string().trim().max(120).optional(),
});

/**
 * ⚠️ A SEPARATE ACTION FROM MEDICATION, and separate on purpose. A supplement
 * writes to tier2.patient_supplement, which has no confirmation columns at all
 * — there is no state in which it becomes prescribable (W3's exit criterion).
 * One combined action with a `kind` flag would put that separation one typo
 * away from collapsing.
 */
export async function submitSupplement(input: z.infer<typeof supplementSchema>): Promise<DeclarationResult> {
  const parsed = supplementSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Denumirea este obligatorie.");
  const auth = await requirePatientAt(parsed.data.practiceId, parsed.data.patientId);
  if (!auth.ok) return auth.failure;

  const result = await declareSupplement(auth.ctx, {
    patientId: parsed.data.patientId,
    practiceId: parsed.data.practiceId,
    name: parsed.data.name,
    dose: parsed.data.dose ?? null,
  });
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true };
}

const historySchema = z.object({
  practiceId: z.uuid(),
  /** A Persoană în grijă of the account (#82); the holder when absent. */
  patientId: z.uuid().optional(),
  category: z.enum([
    "family",
    "personal_pathological",
    "personal_physiological",
    "surgical",
    "risk_factor",
    "immunisation",
  ]),
  selection: z.string().trim().min(1).max(200),
  description: z.string().trim().min(1).max(300),
});

export async function submitHistoryItem(input: z.infer<typeof historySchema>): Promise<DeclarationResult> {
  const parsed = historySchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Selectați o intrare.");
  const auth = await requirePatientAt(parsed.data.practiceId, parsed.data.patientId);
  if (!auth.ok) return auth.failure;

  const result = await declareHistoryItem(auth.ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Proposals and consents
// ---------------------------------------------------------------------------

const proposalSchema = z.object({
  practiceId: z.uuid(),
  /** A Persoană în grijă of the account (#82); the holder when absent. */
  patientId: z.uuid().optional(),
  target: z.enum(["allergy", "medication", "history", "demographics", "supplement"]),
  payload: z.record(z.string(), z.unknown()),
});

/**
 * ⚠️ A PROPOSAL, NOT A WRITE. Identity is what every other record is keyed to,
 * so a patient editing their own CNP in place could silently re-point their
 * entire record. The physician reconciles.
 */
export async function submitProposal(input: z.infer<typeof proposalSchema>): Promise<DeclarationResult> {
  const parsed = proposalSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const auth = await requirePatientAt(parsed.data.practiceId, parsed.data.patientId);
  if (!auth.ok) return auth.failure;

  const result = await proposeUpdate(auth.ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true };
}

const consentSchema = z.object({
  practiceId: z.uuid(),
  /** A Persoană în grijă of the account (#82); the holder when absent. */
  patientId: z.uuid().optional(),
  // 🔴 audio_recording is ABSENT and must stay absent. Law 46/2003 requires
  // recording consent to be taken in the office at the visit (§11.1), which is
  // why W9 assigns it `in_office_only`. A portal grant would be exactly the
  // remote collection the law forbids.
  kind: z.enum(["gdpr_contact", "gdpr_health_data"]),
});

export async function submitConsent(input: z.infer<typeof consentSchema>): Promise<DeclarationResult> {
  const parsed = consentSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      "VALIDATION",
      "Consimțământul de înregistrare se semnează la cabinet.",
    );
  }
  const auth = await requirePatientAt(parsed.data.practiceId, parsed.data.patientId);
  if (!auth.ok) return auth.failure;

  const result = await grantConsent(auth.ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true };
}

const revokeSchema = z.object({
  practiceId: z.uuid(),
  /** A Persoană în grijă of the account (#82); the holder when absent. */
  patientId: z.uuid().optional(),
  // Any kind may be revoked, including audio_recording — withdrawal must never
  // be narrower than granting (GDPR Art. 7(3)).
  kind: z.string().trim().min(2).max(40),
});

/**
 * 🔴 Withdrawal must be as easy as granting was (GDPR Art. 7(3)). No
 * confirmation step, no reason required, no path by which the practice can
 * refuse — and W9's engine treats a revoked consent as ANSWERED, so the
 * patient is not re-asked at their next booking. Both halves are what make the
 * right real rather than nominal.
 */
export async function withdrawConsent(
  input: z.infer<typeof revokeSchema>,
): Promise<DeclarationResult & { revoked?: number }> {
  const parsed = revokeSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const auth = await requirePatientAt(parsed.data.practiceId, parsed.data.patientId);
  if (!auth.ok) return auth.failure;

  const result = await revokeConsent(auth.ctx, parsed.data);
  if (!result.ok) return fail(result.error.code, result.error.message);
  return { ok: true, revoked: result.revoked };
}
