"use server";

import { z } from "zod";

import type { DocumentKind } from "@/features/documents/catalogue";
import { DOCUMENT_KINDS } from "@/features/documents/kinds";
import {
  issueFormDocumentForContext,
  prepareFormDocumentForContext,
} from "@/features/documents/server/form-documents";
import {
  issueDocumentForContext,
  listDocumentOptionsForContext,
  previewDocumentForContext,
} from "@/features/documents/server/issue-flow";
import {
  confirmReferralForContext,
  draftReferralForContext,
  listReferralsForContext,
} from "@/features/documents/server/referral";
import { issueReferralForContext } from "@/features/documents/server/referral-issue";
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
  // Confirming issues the letter: the PDF is frozen now, not at download.
  // A failure here leaves it confirmed; the PDF route issues it on first open.
  const issued = await issueReferralForContext(ctx, { referralId: parsed.data.referralId });
  if (!issued.ok) console.error("referral issue after confirm failed", issued.message);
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

// ---------------------------------------------------------------------------
// Issued documents (W7 UI, plan phase B)
// ---------------------------------------------------------------------------
// Physician-only, like the referral actions above: issuing a document is a
// clinical act carried out under the physician's own parafa.

/** The catalogue, with the statutory five marked unavailable AND explained. */
export async function listDocumentOptions() {
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  return {
    ok: true as const,
    data: { options: await listDocumentOptionsForContext(ctx) },
  };
}

const previewSchema = z.object({
  visitId: z.uuid(),
  kind: z.string().min(2).max(60),
  question: z.string().trim().max(2_000).optional(),
});

/** Step one — render the template over the visit's confirmed content. */
export async function previewDocument(input: z.infer<typeof previewSchema>) {
  const parsed = previewSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await previewDocumentForContext(ctx, {
    visitId: parsed.data.visitId,
    kind: parsed.data.kind as DocumentKind,
    question: parsed.data.question ?? null,
  });
  if (!result.ok) {
    // UNCONFIRMED and STATUTORY are the two refusals a physician most needs
    // stated plainly rather than flattened into "a apărut o eroare".
    return fail(
      result.error.code === "UNCONFIRMED" ? "CONFLICT" : "GONE",
      result.error.message,
    );
  }
  return { ok: true as const, data: { body: result.body } };
}

const issueSchema = z.object({
  visitId: z.uuid(),
  kind: z.string().min(2).max(60),
  // The physician's FINAL text. Bounded, but not otherwise constrained — the
  // whole point of the edit step is that the prose is theirs.
  body: z.string().trim().min(20).max(40_000),
});

/**
 * Step two — freeze the physician's text as an archived PDF.
 *
 * ⚠️ The confirmed-content gate re-runs inside issueDocumentForContext. A
 * successful preview is NOT carried forward as permission: the body parameter
 * carries the prose, never the authorization.
 */
export async function issueDocument(input: z.infer<typeof issueSchema>) {
  const parsed = issueSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Documentul nu poate fi gol.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;

  const result = await issueDocumentForContext(ctx, {
    visitId: parsed.data.visitId,
    kind: parsed.data.kind as DocumentKind,
    body: parsed.data.body,
  });
  if (!result.ok) {
    return fail(
      result.error.code === "UNCONFIRMED" ? "CONFLICT" : "GONE",
      result.error.message,
    );
  }
  return { ok: true as const, data: { documentId: result.documentId } };
}

// ── Form-based documents (0080) ────────────────────────────────────────────

const formKindSchema = z.object({
  visitId: z.uuid(),
  kind: z.enum(DOCUMENT_KINDS),
});

/** The practice's form for the document, prefilled from the confirmed visit. */
export async function prepareFormDocument(input: z.infer<typeof formKindSchema>) {
  const parsed = formKindSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  const result = await prepareFormDocumentForContext(ctx, parsed.data);
  if (!result.ok) {
    return fail(result.error.code === "UNCONFIRMED" ? "CONFLICT" : "GONE", result.error.message);
  }
  return { ok: true as const, data: result.data };
}

const issueFormSchema = formKindSchema.extend({
  values: z.record(z.string(), z.unknown()),
});

/**
 * Issue a form-based document. Values are re-validated server-side against
 * the form (plain fields) and the nomenclatures (ICD-10, medicines), and the
 * confirmed-note gate re-runs — nothing from the prepare step is trusted.
 */
export async function issueFormDocument(input: z.infer<typeof issueFormSchema>) {
  const parsed = issueFormSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePhysician();
  if (!ctx) return FORBIDDEN;
  const result = await issueFormDocumentForContext(ctx, parsed.data);
  if (!result.ok) {
    const code =
      result.error.code === "UNCONFIRMED"
        ? "CONFLICT"
        : result.error.code === "VALIDATION"
          ? "VALIDATION"
          : "GONE";
    return fail(code, result.error.message);
  }
  return { ok: true as const, data: { documentId: result.documentId } };
}
