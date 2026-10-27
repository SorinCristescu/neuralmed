import { sql } from "drizzle-orm";

import { chooseAccountRecord } from "@/features/patients/match";
import { readAccountCandidates, readEmailCandidates } from "@/features/patients/server/account-candidates";
import { decideLinks, groupByPerson } from "@/features/portal/link-questions";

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
  /** The account holder (self) or a Persoană în grijă (care), 0120. */
  relation: "self" | "care";
};

/** The account's Pacienți (0120): the holder first, then those in care. */
async function readAccountPatients(tx: Tier2Tx, clerkUserId: string): Promise<PortalPatient[]> {
  const rows = (await tx.execute(sql`
    select p.id, p.full_name, p.created_by_practice_id, l.relation
    from tier2.patient_account_link l
    join tier2.patients p on p.id = l.patient_id
    where l.clerk_user_id = ${clerkUserId}
    order by (l.relation = 'self') desc, p.created_at asc, p.id
  `)) as unknown as { id: string; full_name: string; created_by_practice_id: string; relation: "self" | "care" }[];
  return rows.map((r) => ({ id: r.id, fullName: r.full_name, practiceId: r.created_by_practice_id, relation: r.relation }));
}

/**
 * The account's Pacienți, binding the holder's own record on first sign-in.
 *
 * First sign-in: while the account has no `self` link, claim exactly ONE
 * unbound row a verified identifier matches (RLS policy patients_bind_portal
 * gates candidate visibility). Since 0046 an identity may bind one row PER
 * practice — the automatic first bind takes the OLDEST candidate only; rows at
 * further practices stay unbound until the patient completes the CNP-verified
 * linking flow (W6, docs/decisions/patient-portability.md §3). A family on the
 * contact, in any cabinet, binds nothing here: the portal asks the name and
 * birth date first (spec #1, D13; patients/account-link). A Persoană în grijă
 * already linked is never a candidate (account-candidates.ts).
 */
async function resolveAccountPatients(ctx: PatientPortalContext, db: Tier2Db): Promise<PortalPatient[]> {
  return runWithPatientContext(
    ctx,
    async (tx) => {
      let people = await readAccountPatients(tx, ctx.clerkUserId);
      // The Aparținător (ticket #84): every Pacient whose Fișă names this
      // verified email as the Aparținător's is „în grija mea”, before the
      // email and phone flows below can take the child for the holder.
      if (ctx.email) {
        const [linked] = (await tx.execute(sql`select tier2.portal_link_guardian() as n`)) as unknown as { n: number }[];
        if ((linked?.n ?? 0) > 0) people = await readAccountPatients(tx, ctx.clerkUserId);
      }
      // The verified email (ticket #83): records of the holder link by
      // themselves; anyone else on the address is a question for the portal
      // (link-questions.ts), so the phone flow below does not guess.
      if (ctx.email) {
        const onEmail = groupByPerson(await readEmailCandidates(tx, ctx.clerkUserId, ctx.email));
        if (onEmail.length > 0) {
          const holder = people.filter((p) => p.relation === "self").map((p) => p.fullName);
          const { link } = decideLinks(onEmail, holder);
          for (const person of link) {
            for (const r of person.records) await tx.execute(sql`select tier2.portal_answer_link(${r.id}, 'self')`);
          }
          return link.length > 0 ? readAccountPatients(tx, ctx.clerkUserId) : people;
        }
      }
      if (!people.some((p) => p.relation === "self") && (ctx.phoneHash || ctx.email)) {
        try {
          const { candidates } = await readAccountCandidates(tx, ctx.clerkUserId);
          const decision = chooseAccountRecord(candidates);
          if (decision.kind === "bind") {
            await tx.execute(sql`
              update tier2.patients set clerk_user_id = ${ctx.clerkUserId}
              where id = ${decision.id} and clerk_user_id is null
            `);
            people = await readAccountPatients(tx, ctx.clerkUserId);
          }
        } catch {
          return people;
        }
      }
      return people;
    },
    db,
  );
}

// Resolve the Pacient a portal request is about, then audit and run. The
// account names one of its own Pacienți by `patientId` (a Persoană în grijă,
// ticket #82); without one it is the account holder. A patientId the account
// is not linked to resolves to nothing: fn never runs, nothing is logged, and
// the caller answers as if the record did not exist. The resolve step reads
// ONLY the account's own links, keyed by its server-verified Clerk identity;
// the audit row is written before any further PHI is touched.
export async function runWithAuditedPatientContext<T>(
  ctx: PatientPortalContext,
  audit: AuditDescriptor,
  fn: (tx: Tier2Tx, patient: PortalPatient) => Promise<T>,
  db: Tier2Db = db2,
  opts: { patientId?: string } = {},
): Promise<T | null> {
  const people = await resolveAccountPatients(ctx, db);
  const patient = opts.patientId
    ? people.find((p) => p.id === opts.patientId)
    : (people.find((p) => p.relation === "self") ?? people[0]);
  if (!patient) return null;

  await logAccess({
    actorClerkId: ctx.clerkUserId,
    practiceId: patient.practiceId,
    patientId: patient.id,
    ...audit,
  });
  return runWithPatientContext(ctx, (tx) => fn(tx, patient), db);
}

/**
 * Every Pacient of the account at once (the portal's start screen: the
 * holder and the Persoane în grijă, ticket #82). One audit row per Pacient
 * shown, each anchored on that Pacient's cabinet.
 */
export async function runWithAuditedPortalAccount<T>(
  ctx: PatientPortalContext,
  audit: AuditDescriptor,
  fn: (tx: Tier2Tx, people: PortalPatient[]) => Promise<T>,
  db: Tier2Db = db2,
): Promise<T | null> {
  const people = await resolveAccountPatients(ctx, db);
  if (people.length === 0) return null;
  for (const p of people) {
    await logAccess({ actorClerkId: ctx.clerkUserId, practiceId: p.practiceId, patientId: p.id, ...audit });
  }
  return runWithPatientContext(ctx, (tx) => fn(tx, people), db);
}
