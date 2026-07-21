import "server-only";

import { sql } from "drizzle-orm";
import { eq } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";
import type { Period } from "@/features/reports/server/reports";

// Compliance & audit reports (TASK-070, §2.4) — Admin, plus a physician for
// THEIR OWN rows. Access log via the 0038 read-only grant (immutable from
// the app: SELECT only); consent status is registration data, not clinical
// content, so the admin may see it.

// --- Access log (GDPR accountability, CSV) -----------------------------------

export type AccessLogRow = {
  at: string;
  actor: string; // member display name or 'system'
  action: string;
  resourceTable: string | null;
  patientId: string | null; // opaque id — identity stays out of the CSV
};

export async function accessLogReport(
  ctx: PracticeContext,
  scope: { isAdmin: boolean; physicianId: string },
  period: Period,
  limit = 5000,
): Promise<AccessLogRow[]> {
  // Admin: the practice's whole log. Physician (non-admin): only their own
  // actor rows — they audit themselves, not colleagues.
  const actorClause = scope.isAdmin
    ? sql``
    : sql`and a.actor_member_id = ${scope.physicianId}`;
  const rows = (await db1.execute(sql`
    select a.at, a.actor_member_id, a.actor_clerk_id, a.action,
           a.resource_table, a.patient_id
    from audit.access_log a
    where a.practice_id = ${ctx.practiceId}
      and a.at between ${period.fromIso}::timestamptz and ${period.toIso}::timestamptz
      ${actorClause}
    order by a.at desc
    limit ${limit}
  `)) as unknown as {
    at: string | Date;
    actor_member_id: string | null;
    actor_clerk_id: string;
    action: string;
    resource_table: string | null;
    patient_id: string | null;
  }[];

  const memberRows = await db1
    .select({ id: members.id, name: members.displayName })
    .from(members)
    .where(eq(members.practiceId, ctx.practiceId));
  const nameById = new Map(memberRows.map((m) => [m.id, m.name]));

  return rows.map((r) => ({
    at: new Date(r.at).toISOString(),
    actor: r.actor_member_id
      ? (nameById.get(r.actor_member_id) ?? "membru")
      : r.actor_clerk_id, // 'system' for webhook/job paths
    action: r.action,
    resourceTable: r.resource_table,
    patientId: r.patient_id,
  }));
}

// --- Consent status per patient (Excel) --------------------------------------

export type ConsentRow = {
  patientName: string;
  kind: string;
  grantedAt: string;
  revokedAt: string | null;
};

export async function consentsReport(
  ctx: PracticeContext,
): Promise<ConsentRow[]> {
  // Patient name + consent status is REGISTRATION data (who signed what),
  // not clinical content — within the admin's remit per the role matrix.
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "consent.read", resourceTable: "tier2.consents" },
    async (tx) =>
      (await tx.execute(sql`
        select p.full_name, c.kind, c.granted_at, c.revoked_at
        from tier2.consents c
        join tier2.patients p on p.id = c.patient_id
        where c.practice_id = ${ctx.practiceId}
        order by p.full_name, c.kind
      `)) as unknown as {
        full_name: string;
        kind: string;
        granted_at: string | Date;
        revoked_at: string | Date | null;
      }[],
  );
  return rows.map((r) => ({
    patientName: r.full_name,
    kind: r.kind,
    grantedAt: new Date(r.granted_at).toISOString(),
    revokedAt: r.revoked_at ? new Date(r.revoked_at).toISOString() : null,
  }));
}
