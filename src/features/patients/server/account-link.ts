import "server-only";

import { sql } from "drizzle-orm";

import { chooseAccountRecord, type AccountCandidate } from "@/features/patients/match";
import { createSystemTask } from "@/features/tasks/server/tasks";
import { logAccess } from "@/lib/db/audit/log";
import { db1 } from "@/lib/db/tier1/client";
import { runWithPatientContext, type PatientPortalContext, type Tier2Tx } from "@/lib/db/session";

// Legarea contului din portal (spec #1, D13). The first sign-in links the one
// record on the verified contact by itself (lib/db/session). When a family
// shares the contact, the person states their full name and birth date and
// only the record they fit is linked. Nothing fitting links nothing: the
// portal says «Cabinetul vă va contacta» and Recepția gets a task. One try a
// day: guessing a relative's name and birth date gains nothing.

/**
 * What the portal shows: the record ("linked"), the question ("ask"), the
 * promise of a call after a failed try ("contact"), or that no record of a
 * cabinet is on this contact ("none").
 */
export type PortalLinkState = "linked" | "ask" | "contact" | "none";

const FAILED = "portal_link_attempt.write";

export async function portalLinkState(ctx: PatientPortalContext): Promise<PortalLinkState> {
  const { linked, candidates } = await runWithPatientContext(ctx, readAccount(ctx));
  if (linked) return "linked";
  if (candidates.length === 0) return "none";
  return (await failedToday(ctx.clerkUserId)) ? "contact" : "ask";
}

/** The person says who they are: link the record they fit, or call them. */
export async function confirmPortalIdentity(
  ctx: PatientPortalContext,
  stated: { fullName: string; dateOfBirth: string },
): Promise<{ kind: "linked" } | { kind: "contact" } | { kind: "none" }> {
  if (await failedToday(ctx.clerkUserId)) return { kind: "contact" };

  const outcome = await runWithPatientContext(ctx, async (tx) => {
    const { linked, candidates } = await readAccount(ctx)(tx);
    if (linked) return { kind: "linked" as const };
    if (candidates.length === 0) return { kind: "none" as const };
    const decision = chooseAccountRecord(candidates, stated);
    if (decision.kind !== "bind") return { kind: "contact" as const, candidates };
    await tx.execute(sql`
      update tier2.patients set clerk_user_id = ${ctx.clerkUserId}
      where id = ${decision.id} and clerk_user_id is null
    `);
    const practiceId = candidates.find((c) => c.id === decision.id)!.practiceId;
    return { kind: "bound" as const, patientId: decision.id, practiceId };
  });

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
  if (outcome.kind !== "contact") return outcome;

  // Each cabinet holding a record on this contact is told: they know the
  // family and can call back.
  const practiceIds = [...new Set(outcome.candidates.map((c) => c.practiceId))];
  for (const practiceId of practiceIds) {
    await logAccess({
      actorClerkId: ctx.clerkUserId,
      practiceId,
      action: FAILED,
      resourceTable: "tier2.patients",
    });
    const names = outcome.candidates.filter((c) => c.practiceId === practiceId).map((c) => c.fullName);
    await createSystemTask({
      practiceId,
      assigneeRole: "assistant",
      source: "portal_link",
      detail: {
        kind: "portal_link",
        reason: `Contul din portal nu a putut fi legat: „${stated.fullName}”, n. ${roDate(stated.dateOfBirth)}`,
        details: `Pe acest contact: ${names.join(", ")}`,
        patientPhone: ctx.phone ?? ctx.email ?? null,
      },
    });
  }
  return { kind: "contact" };
}

/** The account's linked record, else the unlinked records its verified contact reaches. */
function readAccount(ctx: PatientPortalContext) {
  return async (tx: Tier2Tx): Promise<{ linked: boolean; candidates: AccountCandidate[] }> => {
    const rows = (await tx.execute(sql`
      select id, full_name, date_of_birth::text as date_of_birth, created_by_practice_id,
             clerk_user_id is not null as linked
      from tier2.patients
      where clerk_user_id = ${ctx.clerkUserId} or clerk_user_id is null
      order by created_at asc, id
    `)) as unknown as {
      id: string;
      full_name: string;
      date_of_birth: string | null;
      created_by_practice_id: string;
      linked: boolean;
    }[];
    return {
      linked: rows.some((r) => r.linked),
      candidates: rows.map((r) => ({
        id: r.id,
        fullName: r.full_name,
        dateOfBirth: r.date_of_birth,
        practiceId: r.created_by_practice_id,
      })),
    };
  };
}

async function failedToday(clerkUserId: string): Promise<boolean> {
  // audit.access_log is SELECT-readable by tier1_worker since 0038.
  const [row] = (await db1.execute(sql`
    select exists (
      select 1 from audit.access_log
      where actor_clerk_id = ${clerkUserId} and action = ${FAILED}
        and at > now() - interval '1 day'
    ) as failed
  `)) as unknown as { failed: boolean }[];
  return row?.failed ?? false;
}

function roDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}
