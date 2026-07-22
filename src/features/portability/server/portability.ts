import "server-only";

import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { logAccess } from "@/lib/db/audit/log";
import {
  runWithAuditedPracticeContext,
  runWithPatientContext,
  type PatientPortalContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { userAccountLinks, userAccounts } from "@/lib/db/tier1/schema";

// Cross-org patient portability core (W6 — TASK-118/119/120; design +
// legal frame in docs/decisions/patient-portability.md). SHIPS DARK:
// every surface checks portabilityEnabled(); the schema (0046) is inert
// without these paths.

export function portabilityEnabled(): boolean {
  return process.env.PORTABILITY_ENABLED === "1";
}

const LINK_ATTEMPTS_PER_DAY = 3;

// ---------------------------------------------------------------------------
// TASK-118 — linking an ADDITIONAL practice. The bind-candidate RLS floor
// (verified phone/email match) still applies; on top, the patient must
// supply the CNP, compared INSIDE the tier2 patient-context transaction —
// the CNP never leaves tier2, never lands in tier1, and is never stored by
// this flow. Failed attempts are audited and rate-limited per day.
// ---------------------------------------------------------------------------

export type LinkResult =
  | { ok: true; practiceId: string }
  | { ok: false; reason: "rate_limited" | "no_candidate" | "cnp_mismatch" };

async function failedLinkAttemptsToday(clerkUserId: string): Promise<number> {
  // audit.access_log is SELECT-readable by tier1_worker since 0038.
  const rows = (await db1.execute(sql`
    select count(*)::int as n from audit.access_log
    where actor_clerk_id = ${clerkUserId}
      and action = 'link_attempt.write'
      and at > now() - interval '1 day'
  `)) as unknown as { n: number }[];
  return rows[0]?.n ?? 0;
}

export async function linkAdditionalPractice(
  ctx: PatientPortalContext,
  input: { cnp: string },
): Promise<LinkResult> {
  const cnp = input.cnp.replace(/\D/g, "");
  if ((await failedLinkAttemptsToday(ctx.clerkUserId)) >= LINK_ATTEMPTS_PER_DAY) {
    return { ok: false, reason: "rate_limited" };
  }

  const outcome = await runWithPatientContext(ctx, async (tx) => {
    // Candidates = unbound rows a VERIFIED identifier already matches
    // (patients_select_bind_candidate). The CNP check happens here, in
    // tier2, app-level — a mismatch binds nothing.
    const candidates = (await tx.execute(sql`
      select id, cnp, created_by_practice_id from tier2.patients
      where clerk_user_id is null
    `)) as unknown as {
      id: string;
      cnp: string | null;
      created_by_practice_id: string;
    }[];
    if (candidates.length === 0) {
      return { kind: "no_candidate" as const };
    }
    const match = candidates.find((c) => c.cnp && c.cnp.replace(/\D/g, "") === cnp);
    if (!match) {
      return {
        kind: "cnp_mismatch" as const,
        practiceId: candidates[0].created_by_practice_id,
      };
    }
    await tx.execute(sql`
      update tier2.patients set clerk_user_id = ${ctx.clerkUserId}
      where id = ${match.id} and clerk_user_id is null
    `);
    return {
      kind: "linked" as const,
      patientId: match.id,
      practiceId: match.created_by_practice_id,
    };
  });

  if (outcome.kind === "no_candidate") return { ok: false, reason: "no_candidate" };
  if (outcome.kind === "cnp_mismatch") {
    await logAccess({
      actorClerkId: ctx.clerkUserId,
      practiceId: outcome.practiceId,
      action: "link_attempt.write",
      resourceTable: "tier2.patients",
    });
    return { ok: false, reason: "cnp_mismatch" };
  }

  await logAccess({
    actorClerkId: ctx.clerkUserId,
    practiceId: outcome.practiceId,
    action: "link.write",
    resourceTable: "tier2.patients",
    patientId: outcome.patientId,
  });
  await syncAccountLinks(ctx);
  return { ok: true, practiceId: outcome.practiceId };
}

// tier1 mirror: one user_accounts row per portal identity, one link row per
// bound (practice, patient_ref). Names/emails only — never CNP/clinical.
export async function syncAccountLinks(ctx: PatientPortalContext): Promise<void> {
  const bound = await runWithPatientContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select id, full_name, created_by_practice_id from tier2.patients
      where clerk_user_id = ${ctx.clerkUserId}
      order by created_at asc
    `)) as unknown as {
      id: string;
      full_name: string;
      created_by_practice_id: string;
    }[],
  );
  if (bound.length === 0) return;

  let account = await db1.query.userAccounts.findFirst({
    where: eq(userAccounts.clerkUserId, ctx.clerkUserId),
  });
  if (!account) {
    // Adopt the directory row backfilled from the first patient, else create.
    const byRef = await db1.query.userAccounts.findFirst({
      where: eq(userAccounts.patientRef, bound[0].id),
    });
    if (byRef) {
      await db1
        .update(userAccounts)
        .set({ clerkUserId: ctx.clerkUserId })
        .where(eq(userAccounts.id, byRef.id));
      account = { ...byRef, clerkUserId: ctx.clerkUserId };
    } else {
      const [created] = await db1
        .insert(userAccounts)
        .values({
          clerkUserId: ctx.clerkUserId,
          patientRef: bound[0].id,
          fullName: bound[0].full_name,
          email: ctx.email ?? null,
        })
        .returning();
      account = created;
    }
  }

  for (const row of bound) {
    await db1
      .insert(userAccountLinks)
      .values({
        accountId: account.id,
        practiceId: row.created_by_practice_id,
        patientRef: row.id,
      })
      .onConflictDoNothing();
  }
}

// ---------------------------------------------------------------------------
// TASK-119 — grants (patient side). The patient grants practice B access
// to their summaries at practice A; revocation stamps, never deletes.
// ---------------------------------------------------------------------------

export type LinkedPractice = { practiceId: string; name: string; patientId: string };

export async function listLinkedPractices(
  ctx: PatientPortalContext,
): Promise<LinkedPractice[]> {
  const rows = await runWithPatientContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select id, created_by_practice_id from tier2.patients
      where clerk_user_id = ${ctx.clerkUserId}
    `)) as unknown as { id: string; created_by_practice_id: string }[],
  );
  if (rows.length === 0) return [];
  const names = await db1.query.practices.findMany({
    columns: { id: true, name: true },
  });
  const nameById = new Map(names.map((p) => [p.id, p.name]));
  return rows.map((r) => ({
    practiceId: r.created_by_practice_id,
    name: nameById.get(r.created_by_practice_id) ?? "Cabinet",
    patientId: r.id,
  }));
}

export type GrantView = {
  id: string;
  grantorPracticeId: string;
  granteePracticeId: string;
  revoked: boolean;
};

export async function listGrants(ctx: PatientPortalContext): Promise<GrantView[]> {
  const rows = await runWithPatientContext(ctx, async (tx) =>
    (await tx.execute(sql`
      select id, grantor_practice_id, grantee_practice_id, revoked_at
      from tier2.record_grants
      order by created_at desc
    `)) as unknown as {
      id: string;
      grantor_practice_id: string;
      grantee_practice_id: string;
      revoked_at: string | null;
    }[],
  );
  return rows.map((r) => ({
    id: r.id,
    grantorPracticeId: r.grantor_practice_id,
    granteePracticeId: r.grantee_practice_id,
    revoked: r.revoked_at !== null,
  }));
}

export async function grantAccess(
  ctx: PatientPortalContext,
  input: { grantorPracticeId: string; granteePracticeId: string },
): Promise<{ ok: boolean }> {
  const linked = await listLinkedPractices(ctx);
  const grantor = linked.find((p) => p.practiceId === input.grantorPracticeId);
  const grantee = linked.find((p) => p.practiceId === input.granteePracticeId);
  // Both ends must be the patient's OWN linked practices.
  if (!grantor || !grantee || grantor.practiceId === grantee.practiceId) {
    return { ok: false };
  }

  await runWithPatientContext(ctx, (tx) =>
    tx.execute(sql`
      insert into tier2.record_grants
        (patient_id, grantor_practice_id, grantee_practice_id)
      values (${grantor.patientId}, ${input.grantorPracticeId}, ${input.granteePracticeId})
      on conflict (patient_id, grantor_practice_id, grantee_practice_id)
        do update set revoked_at = null
    `),
  );
  await logAccess({
    actorClerkId: ctx.clerkUserId,
    practiceId: input.grantorPracticeId,
    action: "grant.write",
    resourceTable: "tier2.record_grants",
    resourceId: input.granteePracticeId,
    patientId: grantor.patientId,
  });
  return { ok: true };
}

export async function revokeGrant(
  ctx: PatientPortalContext,
  input: { grantId: string },
): Promise<{ ok: boolean }> {
  const rows = await runWithPatientContext(ctx, async (tx) =>
    (await tx.execute(sql`
      update tier2.record_grants
      set revoked_at = now()
      where id = ${input.grantId} and revoked_at is null
      returning patient_id, grantor_practice_id, grantee_practice_id
    `)) as unknown as {
      patient_id: string;
      grantor_practice_id: string;
      grantee_practice_id: string;
    }[],
  );
  if (rows.length === 0) return { ok: false };
  await logAccess({
    actorClerkId: ctx.clerkUserId,
    practiceId: rows[0].grantor_practice_id,
    action: "grant.delete",
    resourceTable: "tier2.record_grants",
    resourceId: rows[0].grantee_practice_id,
    patientId: rows[0].patient_id,
  });
  return { ok: true };
}

// ---------------------------------------------------------------------------
// TASK-120 — the practice-side read: granted FOREIGN summaries for a local
// patient. Every grantor read is audited with BOTH practice ids (grantee =
// the acting practice on the row, grantor = resourceId).
// ---------------------------------------------------------------------------

export type ForeignSummary = {
  grantorPracticeName: string;
  summary: string;
  createdAt: string;
};

export async function listForeignSummariesForContext(
  ctx: PracticeContext,
  params: { patientId: string },
): Promise<ForeignSummary[]> {
  // Identity resolution is tier1: local patient → account → other links.
  const localLink = await db1.query.userAccountLinks.findFirst({
    where: and(
      eq(userAccountLinks.practiceId, ctx.practiceId),
      eq(userAccountLinks.patientRef, params.patientId),
    ),
  });
  if (!localLink) return [];
  const otherLinks = await db1.query.userAccountLinks.findMany({
    where: eq(userAccountLinks.accountId, localLink.accountId),
  });
  const foreign = otherLinks.filter((l) => l.practiceId !== ctx.practiceId);
  if (foreign.length === 0) return [];

  const names = await db1.query.practices.findMany({ columns: { id: true, name: true } });
  const nameById = new Map(names.map((p) => [p.id, p.name]));

  const out: ForeignSummary[] = [];
  for (const link of foreign) {
    // Per-grantor audited read: grantee practice acts, grantor recorded.
    const rows = await runWithAuditedPracticeContext(
      ctx,
      {
        action: "foreign_summary.read",
        resourceTable: "tier2.visit_summaries",
        resourceId: link.practiceId, // the GRANTOR practice
        patientId: params.patientId, // the LOCAL patient anchor
      },
      async (tx) =>
        (await tx.execute(sql`
          select summary, created_at from tier2.visit_summaries
          where patient_id = ${link.patientRef}
            and practice_id = ${link.practiceId}
          order by created_at desc
          limit 50
        `)) as unknown as { summary: string; created_at: string | Date }[],
    );
    for (const row of rows) {
      out.push({
        grantorPracticeName: nameById.get(link.practiceId) ?? "Cabinet",
        summary: row.summary,
        createdAt: new Date(row.created_at).toISOString(),
      });
    }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
