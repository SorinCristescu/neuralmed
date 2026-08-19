"use server";

import { z } from "zod";

import {
  acknowledgeUpstream,
  applyMandatedMerge,
  listMergeLog,
  listUpstreamUpdates,
  type UpstreamUpdate,
} from "@/features/forms/server/upstream";
import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";

// Upstream-update actions (W8 UI, plan phase D).
//
// ⚠️ A SEPARATE FILE FROM upstream.ts, for the same reason every other phase
// needed one: marking upstream.ts `"use server"` would export
// applyMandatedMerge as a POST endpoint taking a caller-supplied practiceId.
// That function is the only thing in the product that rewrites a practice's
// active template without asking; handing its tenancy to the client would be
// the worst version of that.
//
// Admin capability throughout. Deciding whether to take an upstream change to
// a consent form is practice governance, not clinical work — and the merge log
// is the record of what was changed without asking, which an owner reads.

type ErrorCode = "FORBIDDEN" | "VALIDATION" | "GONE" | "CONFLICT";

/**
 * ⚠️ The FAILURE branch is its own named type, not `UpstreamActionResult`.
 * A shared `{ok:true} | {ok:false}` used as a constant widens every reader's
 * return type — a read action returning `FORBIDDEN` would then claim it might
 * return `{ok:true}` with no data, and the caller could not narrow. The same
 * inference trap cost a debugging round in phase C.
 */
export type UpstreamFailure = {
  ok: false;
  error: { code: ErrorCode; message: string };
};
export type UpstreamActionResult = { ok: true } | UpstreamFailure;

const fail = (code: ErrorCode, message: string): UpstreamFailure => ({
  ok: false,
  error: { code, message },
});
const FORBIDDEN = fail(
  "FORBIDDEN",
  "Doar administratorii gestionează actualizările din bibliotecă.",
);

async function requireAdmin(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return canManage(ctx) ? ctx : null;
}

/** Forks whose origin has moved on. Read-only — notifying never writes. */
export async function getUpstreamUpdates(): Promise<
  { ok: true; updates: UpstreamUpdate[] } | UpstreamFailure
> {
  const ctx = await requireAdmin();
  if (!ctx) return FORBIDDEN;
  return { ok: true, updates: await listUpstreamUpdates(ctx.practiceId) };
}

const ackSchema = z.object({
  practiceTemplateId: z.uuid(),
  version: z.number().int().min(1),
});

/**
 * "We looked, we're staying" — §5.5's default.
 *
 * ⚠️ Acknowledged, NOT merged. The practice's schema is untouched; they simply
 * stop being asked until the NEXT upstream version. That distinction is the
 * whole of "never silently rewrite a practice's active template".
 */
export async function acknowledgeUpdate(
  input: z.infer<typeof ackSchema>,
): Promise<UpstreamActionResult> {
  const parsed = ackSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requireAdmin();
  if (!ctx) return FORBIDDEN;

  // practiceId comes from the session, never from the client — the defect this
  // signature was changed to close.
  const result = await acknowledgeUpstream({
    practiceId: ctx.practiceId,
    practiceTemplateId: parsed.data.practiceTemplateId,
    version: parsed.data.version,
  });
  return result.ok ? { ok: true } : fail("GONE", "Formularul nu există.");
}

const mergeSchema = z.object({ practiceTemplateId: z.uuid() });

/**
 * Apply one of §5.5's two automatic merges.
 *
 * 🔴 THE ACTION CANNOT ASSERT THE CATEGORY. applyMandatedMerge re-derives it
 * and refuses when neither applies — there is no parameter here, and none
 * downstream, by which a caller could force a merge of an ordinary update.
 * The refusal message is the one a practice should read: this update is theirs
 * to choose.
 */
export async function mergeUpstream(
  input: z.infer<typeof mergeSchema>,
): Promise<UpstreamActionResult> {
  const parsed = mergeSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requireAdmin();
  if (!ctx) return FORBIDDEN;

  const result = await applyMandatedMerge({
    practiceId: ctx.practiceId,
    practiceTemplateId: parsed.data.practiceTemplateId,
  });
  return result.ok ? { ok: true } : fail("CONFLICT", result.message);
}

export type MergeLogEntry = {
  id: string;
  templateId: string;
  sourceStarterKey: string;
  fromVersion: number | null;
  toVersion: number;
  reason: string;
  changeNote: string | null;
  mergedAt: string;
};

/** What was merged into this practice's templates WITHOUT asking. */
export async function getMergeLog(): Promise<
  { ok: true; entries: MergeLogEntry[] } | UpstreamFailure
> {
  const ctx = await requireAdmin();
  if (!ctx) return FORBIDDEN;
  const rows = await listMergeLog(ctx.practiceId);
  return {
    ok: true,
    entries: rows.map((r) => ({
      id: r.id,
      templateId: r.practiceTemplateId,
      sourceStarterKey: r.sourceStarterKey,
      fromVersion: r.fromVersion,
      toVersion: r.toVersion,
      reason: r.reason,
      changeNote: r.changeNote,
      mergedAt: new Date(r.mergedAt).toISOString(),
    })),
  };
}
