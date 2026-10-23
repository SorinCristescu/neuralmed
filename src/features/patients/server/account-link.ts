import "server-only";

import { sql } from "drizzle-orm";

import { chooseAccountRecord } from "@/features/patients/match";
import { readAccountCandidates } from "@/features/patients/server/account-candidates";
import { createSystemTask } from "@/features/tasks/server/tasks";
import { logAccess } from "@/lib/db/audit/log";
import { uniqueViolation } from "@/lib/db/errors";
import { db1 } from "@/lib/db/tier1/client";
import { runWithPatientContext, type PatientPortalContext } from "@/lib/db/session";

// Legarea contului din portal (spec #1, D13). The first sign-in links the
// record by itself when only one person is on the verified contact
// (lib/db/session). When a family shares it, the person states their full
// name and birth date and only the record they fit is linked. Nothing
// fitting links nothing: the portal says «Cabinetul vă va contacta» and
// Recepția gets one task a day. Three tries a day cover a typo without
// letting anyone guess a relative's name and birth date.
//
// Audit: like the portability flow, the rows are read before the audit row,
// because the cabinet (audit.practice_id) is known only from them. Nothing
// read leaves this module but the decision.

/**
 * What the portal shows an account without a record: its record
 * ("linked"), the question ("ask"), the question again after a failed try
 * ("retry"), only the promise of a call once the day's tries are spent
 * ("contact"), or that no cabinet has a record on this contact ("none").
 */
export type PortalLinkState = "linked" | "ask" | "retry" | "contact" | "none";

const TRIES_PER_DAY = 3;
const FAILED_ATTEMPT = "portal_link_attempt.write";

export async function portalLinkState(ctx: PatientPortalContext): Promise<PortalLinkState> {
  const { linked, candidates } = await runWithPatientContext(ctx, (tx) =>
    readAccountCandidates(tx, ctx.clerkUserId),
  );
  if (linked) return "linked";
  if (candidates.length === 0) return "none";
  const failed = await failedTriesToday(ctx.clerkUserId);
  return failed === 0 ? "ask" : failed < TRIES_PER_DAY ? "retry" : "contact";
}

export type ConfirmResult =
  | { kind: "linked" }
  | { kind: "none" }
  /** Not linked: the cabinet calls back. triesLeft: further tries today. */
  | { kind: "contact"; triesLeft: number };

/** The person says who they are: link the record they fit, or call them. */
export async function confirmPortalIdentity(
  ctx: PatientPortalContext,
  stated: { fullName: string; dateOfBirth: string },
): Promise<ConfirmResult> {
  const failed = await failedTriesToday(ctx.clerkUserId);
  if (failed >= TRIES_PER_DAY) return { kind: "contact", triesLeft: 0 };

  const outcome = await runWithPatientContext(ctx, async (tx) => {
    const { linked, candidates } = await readAccountCandidates(tx, ctx.clerkUserId);
    if (linked) return { kind: "linked" as const };
    if (candidates.length === 0) return { kind: "none" as const };
    const decision = chooseAccountRecord(candidates, stated);
    if (decision.kind !== "bind") return { kind: "unknown" as const, candidates };
    // Another tab may have linked this account (or this record) a moment
    // ago: the row is claimed only while still free.
    const claimed = (await tx.execute(sql`
      update tier2.patients set clerk_user_id = ${ctx.clerkUserId}
      where id = ${decision.id} and clerk_user_id is null
      returning id
    `)) as unknown as { id: string }[];
    if (claimed.length === 0) return { kind: "raced" as const };
    const practiceId = candidates.find((c) => c.id === decision.id)!.practiceId;
    return { kind: "bound" as const, patientId: decision.id, practiceId };
  }).catch((err: unknown) => {
    // patients_practice_clerk_unique: this account took a record of that
    // cabinet in a parallel request.
    if (uniqueViolation(err)) return { kind: "raced" as const };
    throw err;
  });

  if (outcome.kind === "raced") {
    return (await portalLinkState(ctx)) === "linked" ? { kind: "linked" } : { kind: "contact", triesLeft: 0 };
  }
  if (outcome.kind === "bound") {
    await logAccess({
      actorClerkId: ctx.clerkUserId,
      practiceId: outcome.practiceId,
      action: "link.write",
      resourceTable: "tier2.patients",
      patientId: outcome.patientId,
    });
    return { kind: "linked" };
  }
  if (outcome.kind !== "unknown") return outcome;

  // One audit row per try (the day's count), and each cabinet holding a
  // record on this contact is told once a day: they know the family and
  // call back.
  const practiceIds = [...new Set(outcome.candidates.map((c) => c.practiceId))];
  await logAccess({
    actorClerkId: ctx.clerkUserId,
    practiceId: practiceIds[0],
    action: FAILED_ATTEMPT,
    resourceTable: "tier2.patients",
  });
  for (const practiceId of failed === 0 ? practiceIds : []) {
    const names = outcome.candidates.filter((c) => c.practiceId === practiceId).map((c) => c.fullName);
    await createSystemTask({
      practiceId,
      assigneeRole: "assistant",
      source: "portal_link",
      detail: {
        reason: `Contul din portal nu a putut fi legat: „${stated.fullName}”, n. ${roDate(stated.dateOfBirth)}`,
        details: [`Pe acest contact: ${names.join(", ")}`, ctx.email ?? null].filter(Boolean).join(" · "),
        patientPhone: ctx.phone ?? null,
      },
    });
  }
  return { kind: "contact", triesLeft: TRIES_PER_DAY - failed - 1 };
}

/** Failed tries of this account in the last day (one audit row each). */
async function failedTriesToday(clerkUserId: string): Promise<number> {
  // audit.access_log is SELECT-readable by tier1_worker since 0038.
  const [row] = (await db1.execute(sql`
    select count(*)::int as tries
    from audit.access_log
    where actor_clerk_id = ${clerkUserId} and action = ${FAILED_ATTEMPT}
      and at > now() - interval '1 day'
  `)) as unknown as { tries: number }[];
  return row?.tries ?? 0;
}

function roDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}
