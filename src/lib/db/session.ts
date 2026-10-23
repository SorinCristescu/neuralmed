import { sql } from "drizzle-orm";

import { chooseAccountRecord } from "@/features/patients/match";

import {
  getPracticeContext,
  systemPracticeContext,
  type PracticeContext,
} from "@/lib/auth/context";
import { logAccess, type AuditAction } from "@/lib/db/audit/log";
import { db2 } from "@/lib/db/tier2/client";

// THE tier2 access path (TASK-009 + TASK-031). Every tier2 read/write goes
// through a transaction whose first statement sets the RLS session
// variables (set_config(..., true) == SET LOCAL — transaction-scoped,
// parameterizable, safe on the transaction pooler because Supavisor pins
// the connection for the transaction's duration). RLS policies on tier2
// tables key off app.practice_id / app.member_id / app.member_role.
//
// AUDIT IS NOT OPTIONAL: the request-path API (withPracticeContext) and the
// worker API (runWithAuditedPracticeContext) both demand an AuditDescriptor
// — there is no unaudited request-path entry point. The audit row is
// written BEFORE the PHI transaction (intent logging, fail-closed): if the
// audit store is unreachable, PHI is not touched. An over-log (audit row
// for a transaction that then failed) is compliance-safe; the reverse is
// not. runWithPracticeContext stays exported, unaudited, for tests and
// seed scripts ONLY.

type Tier2Db = Pick<typeof db2, "transaction">;
export type Tier2Tx = Parameters<Parameters<typeof db2.transaction>[0]>[0];

export type AuditDescriptor = {
  action: AuditAction;
  patientId?: string;
  resourceTable?: string;
  resourceId?: string;
};

// Context-explicit UNAUDITED primitive — tests and seed scripts only.
// Product code (request handlers, workers) uses the audited entry points.
export async function runWithPracticeContext<T>(
  ctx: PracticeContext,
  fn: (tx: Tier2Tx) => Promise<T>,
  db: Tier2Db = db2,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT set_config('app.practice_id', ${ctx.practiceId}, true),
             set_config('app.member_id', ${ctx.memberId}, true),
             set_config('app.member_role', ${ctx.clinicalRole}, true),
             set_config('app.is_admin', ${ctx.isAdmin ? "true" : "false"}, true)
    `);
    return fn(tx);
  });
}

// Context-explicit audited entry point — webhook/Inngest paths that resolve
// context without a Clerk request (actor recorded as "system" unless the
// context carries a Clerk user).
export async function runWithAuditedPracticeContext<T>(
  ctx: PracticeContext,
  audit: AuditDescriptor,
  fn: (tx: Tier2Tx) => Promise<T>,
  db: Tier2Db = db2,
): Promise<T> {
  await logAccess({
    actorClerkId: ctx.clerkUserId ?? "system",
    // Only the EXPLICIT system brand may record a member-less access; an
    // accidentally-empty memberId on an unbranded context hits the uuid
    // cast in the audit INSERT and blocks the PHI transaction (fail
    // closed) — the audit row is written before PHI is touched.
    actorMemberId: ctx.system ? undefined : ctx.memberId,
    practiceId: ctx.practiceId,
    ...audit,
  });
  return runWithPracticeContext(ctx, fn, db);
}

// Member-less SYSTEM context (TASK-049): inbound channel webhooks (Twilio)
// act for a practice but for no member. Only app.practice_id carries a
// value; the empty member variables make every member/role-scoped policy
// deny — this context reaches only practice-scoped tables
// (tier2.conversations, patients-as-registrar, tasks-insert). Audited as
// actor "system" with NO member id — the only path allowed to do so.
export async function runWithAuditedSystemContext<T>(
  practiceId: string,
  audit: AuditDescriptor,
  fn: (tx: Tier2Tx) => Promise<T>,
  db: Tier2Db = db2,
): Promise<T> {
  await logAccess({ actorClerkId: "system", practiceId, ...audit });
  return runWithPracticeContext(systemPracticeContext(practiceId), fn, db);
}

// Request-path entry point: Clerk auth() -> member row -> audit intent ->
// scoped transaction.
export async function withPracticeContext<T>(
  audit: AuditDescriptor,
  fn: (tx: Tier2Tx) => Promise<T>,
): Promise<T> {
  const ctx = await getPracticeContext();
  return runWithAuditedPracticeContext(ctx, audit, fn);
}

// ---------------------------------------------------------------------------
// PATIENT portal context (TASK-059, FR-025). The third session shape: ONLY
// app.patient_clerk_id carries identity (+ the Clerk-VERIFIED identifiers,
// used once at binding). Practice/member variables stay empty, so every
// practice-scoped policy denies — own-data policies (0032) are the only
// grants. Identifiers MUST come from Clerk's verified lists, never from
// user input.
// ---------------------------------------------------------------------------

export type PatientPortalContext = {
  clerkUserId: string;
  phoneHash?: string; // sha256 hex of a verified E.164 phone
  /** The verified E.164 phone itself: how Recepția calls back (D13). */
  phone?: string;
  email?: string; // lowercased verified email
};

export async function runWithPatientContext<T>(
  ctx: PatientPortalContext,
  fn: (tx: Tier2Tx) => Promise<T>,
  db: Tier2Db = db2,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`
      SELECT set_config('app.patient_clerk_id', ${ctx.clerkUserId}, true),
             set_config('app.patient_phone_hash', ${ctx.phoneHash ?? ""}, true),
             set_config('app.patient_email', ${ctx.email ?? ""}, true)
    `);
    return fn(tx);
  });
}

export type PortalPatient = {
  id: string;
  fullName: string;
  practiceId: string; // created_by_practice_id — anchors the audit row
};

// Resolve (and on first sign-in, BIND) the caller's own patient row, then
// audit and run. Audit ordering note: the resolve step reads ONLY the
// caller's own row, keyed by their own server-verified Clerk identity —
// the audit row (which needs the registrar practice id from that row) is
// written before any further PHI is touched. Returns null when no patient
// record matches the verified identifiers (fn never runs, nothing logged).
export async function runWithAuditedPatientContext<T>(
  ctx: PatientPortalContext,
  audit: AuditDescriptor,
  fn: (tx: Tier2Tx, patient: PortalPatient) => Promise<T>,
  db: Tier2Db = db2,
): Promise<T | null> {
  const patient = await runWithPatientContext(
    ctx,
    async (tx) => {
      const select = () =>
        tx.execute(sql`
          select id, full_name, created_by_practice_id from tier2.patients
          where clerk_user_id = ${ctx.clerkUserId}
          order by created_at asc
        `) as unknown as Promise<
          { id: string; full_name: string; created_by_practice_id: string }[]
        >;
      let rows = await select();
      if (rows.length === 0 && (ctx.phoneHash || ctx.email)) {
        // First sign-in: claim exactly ONE unbound row a verified
        // identifier matches (RLS policy patients_bind_portal gates
        // candidate visibility). Since 0046 an identity may bind one row
        // PER practice — the automatic first bind takes the OLDEST
        // candidate only; rows at further practices stay unbound until the
        // patient completes the CNP-verified linking flow (W6,
        // docs/decisions/patient-portability.md §3). A family on one
        // contact in that cabinet binds nothing here: the portal asks the
        // name and birth date first (spec #1, D13; patients/account-link).
        try {
          const candidates = (await tx.execute(sql`
            select id, full_name, date_of_birth::text as date_of_birth, created_by_practice_id
            from tier2.patients
            where clerk_user_id is null
            order by created_at asc, id
          `)) as unknown as {
            id: string;
            full_name: string;
            date_of_birth: string | null;
            created_by_practice_id: string;
          }[];
          const decision = chooseAccountRecord(
            candidates.map((c) => ({
              id: c.id,
              fullName: c.full_name,
              dateOfBirth: c.date_of_birth,
              practiceId: c.created_by_practice_id,
            })),
          );
          if (decision.kind !== "bind") return null;
          await tx.execute(sql`
            update tier2.patients set clerk_user_id = ${ctx.clerkUserId}
            where id = ${decision.id} and clerk_user_id is null
          `);
          rows = await select();
        } catch {
          return null;
        }
      }
      return rows[0]
        ? {
            id: rows[0].id,
            fullName: rows[0].full_name,
            practiceId: rows[0].created_by_practice_id,
          }
        : null;
    },
    db,
  );
  if (!patient) return null;

  await logAccess({
    actorClerkId: ctx.clerkUserId,
    practiceId: patient.practiceId,
    patientId: patient.id,
    ...audit,
  });
  return runWithPatientContext(ctx, (tx) => fn(tx, patient), db);
}
