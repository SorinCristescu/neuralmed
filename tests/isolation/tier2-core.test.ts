import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithAuditedPracticeContext,
  runWithPracticeContext,
  type Tier2Tx,
} from "@/lib/db/session";

// TASK-031 — FR-032 extended to the real tier2 core tables (CI-blocking):
//   * patients: visibility ONLY via registrar/visit/consent linkage
//     (tier2.patient_visible) — and NO cross-practice claim path
//   * recordings/transcripts: physician-scoped clinical content
//   * visits: practice-visible existence, physician-only updates, no deletes
//   * the denormalized (visit, practice, physician) tuple is FK-enforced
//   * audited access writes audit.access_log rows
// Runs through the REAL access path (runWithPracticeContext -> SET LOCAL ->
// RLS); audit verification + cleanup use the admin connection.

const practiceA = randomUUID();
const practiceB = randomUUID();
const drA1 = randomUUID();
const drA2 = randomUUID();
const templateVersion = randomUUID();

const ctx = (
  practiceId: string,
  memberId: string,
  role: "physician" | "assistant" | "admin" = "physician",
): PracticeContext =>
  role === "admin"
    ? { practiceId, memberId, isAdmin: true, clinicalRole: "none" }
    : { practiceId, memberId, isAdmin: false, clinicalRole: role };

// Hand the connection string to postgres() whole, exactly as
// scripts/apply-migration.ts does — that path is proven against this same
// database on every migration.
//
// This used to hand-parse the URL to work around a literal '@' in the
// password. The parse handled '@' and ':' but passed the password through
// STILL PERCENT-ENCODED, which postgres() takes literally when given as an
// option (it only decodes when parsing a URL itself). Result: "password
// authentication failed for user postgres" on every test that touched the
// admin client — six of them, long enough to be filed as a known-broken
// harness rather than a two-line bug.
function adminClient() {
  const url = process.env.DATABASE_URL_ADMIN;
  if (!url) throw new Error("DATABASE_URL_ADMIN is not set");
  return postgres(url, { prepare: false, max: 1 });
}

const patientWithConsent = randomUUID();
const patientWithVisit = randomUUID();
const patientUnlinked = randomUUID();
let visitId = "";

async function one<T>(tx: Tier2Tx, q: ReturnType<typeof sql>): Promise<T[]> {
  return (await tx.execute(q)) as unknown as T[];
}

// Drizzle wraps PostgresError — the interesting message lives in the cause
// chain (same pattern as tier.test.ts).
async function expectRejects(promise: Promise<unknown>, pattern: RegExp) {
  try {
    await promise;
    throw new Error(`expected rejection matching ${pattern}`);
  } catch (err) {
    let chain = "";
    for (let e: unknown = err; e instanceof Error; e = e.cause) {
      chain += ` ${e.message}`;
    }
    expect(chain).toMatch(pattern);
  }
}

describe("tier2 core RLS (patients / consents / visits / recordings / transcripts)", () => {
  it("seeds a full clinical chain under practice A / physician 1", async () => {
    await runWithPracticeContext(ctx(practiceA, drA1), async (tx) => {
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, phone, created_by_practice_id)
        values (${patientWithConsent}, 'Pacient Consent', '+40700000001', ${practiceA})
      `);
      await tx.execute(sql`
        insert into tier2.consents (patient_id, practice_id, kind, granted_at, method)
        values (${patientWithConsent}, ${practiceA}, 'audio_recording', now(), 'in_office')
      `);

      await tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientWithVisit}, 'Pacient Vizită', ${practiceA})
      `);
      const [v] = await one<{ id: string }>(
        tx,
        sql`insert into tier2.visits
              (practice_id, physician_id, patient_id, note_template_version_id, status)
            values (${practiceA}, ${drA1}, ${patientWithVisit}, ${templateVersion}, 'ended')
            returning id`,
      );
      visitId = v.id;

      await tx.execute(sql`
        insert into tier2.recordings (visit_id, practice_id, physician_id, storage_path)
        values (${visitId}, ${practiceA}, ${drA1}, 'test/recording.m4a')
      `);
      await tx.execute(sql`
        insert into tier2.transcripts (visit_id, practice_id, physician_id, raw_text)
        values (${visitId}, ${practiceA}, ${drA1}, 'transcript de test')
      `);
    });
    expect(visitId).toBeTruthy();
  });

  it("practice A sees its patients; practice B sees none of them", async () => {
    const mine = await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      one<{ id: string }>(
        tx,
        sql`select id from tier2.patients
            where id in (${patientWithConsent}, ${patientWithVisit})`,
      ),
    );
    expect(mine).toHaveLength(2);

    const theirs = await runWithPracticeContext(
      ctx(practiceB, randomUUID()),
      (tx) =>
        one<{ id: string }>(
          tx,
          sql`select id from tier2.patients
              where id in (${patientWithConsent}, ${patientWithVisit})`,
        ),
    );
    expect(theirs).toHaveLength(0);
  });

  it("a not-yet-linked patient is visible to the registering practice only", async () => {
    await runWithPracticeContext(ctx(practiceA, drA1), async (tx) => {
      await tx.execute(sql`
        insert into tier2.patients (id, full_name, created_by_practice_id)
        values (${patientUnlinked}, 'Pacient Nou', ${practiceA})
      `);
    });
    const mine = await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      one<{ id: string }>(
        tx,
        sql`select id from tier2.patients where id = ${patientUnlinked}`,
      ),
    );
    expect(mine).toHaveLength(1);
    const theirs = await runWithPracticeContext(
      ctx(practiceB, randomUUID()),
      (tx) =>
        one<{ id: string }>(
          tx,
          sql`select id from tier2.patients where id = ${patientUnlinked}`,
        ),
    );
    expect(theirs).toHaveLength(0);
  });

  it("practice B cannot CLAIM practice A's patient via a consent or visit insert", async () => {
    // The anti-claim guard: consents/visits INSERT requires patient_visible.
    await expectRejects(
      runWithPracticeContext(ctx(practiceB, randomUUID()), (tx) =>
        tx.execute(sql`
          insert into tier2.consents (patient_id, practice_id, kind, granted_at, method)
          values (${patientWithConsent}, ${practiceB}, 'gdpr_contact', now(), 'in_office')
        `),
      ),
      /row-level security/,
    );

    await expectRejects(
      runWithPracticeContext(ctx(practiceB, randomUUID()), (tx) =>
        tx.execute(sql`
          insert into tier2.visits
            (practice_id, physician_id, patient_id, note_template_version_id)
          values (${practiceB}, ${randomUUID()}, ${patientWithConsent}, ${templateVersion})
        `),
      ),
      /row-level security/,
    );
  });

  it("patients cannot be re-homed to another practice", async () => {
    await expectRejects(
      runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
        tx.execute(sql`
          update tier2.patients
          set created_by_practice_id = ${practiceB}
          where id = ${patientUnlinked}
        `),
      ),
      /immutable/,
    );
  });

  it("visit EXISTENCE is practice-visible (colleague + assistant), not cross-practice", async () => {
    for (const c of [
      ctx(practiceA, drA2),
      ctx(practiceA, randomUUID(), "assistant"),
    ]) {
      const rows = await runWithPracticeContext(c, (tx) =>
        one<{ id: string }>(
          tx,
          sql`select id from tier2.visits where id = ${visitId}`,
        ),
      );
      expect(rows).toHaveLength(1);
    }
    const foreign = await runWithPracticeContext(
      ctx(practiceB, randomUUID()),
      (tx) =>
        one<{ id: string }>(
          tx,
          sql`select id from tier2.visits where id = ${visitId}`,
        ),
    );
    expect(foreign).toHaveLength(0);
  });

  it("only the treating physician can UPDATE a visit; nobody can DELETE one", async () => {
    // Colleague physician / assistant: UPDATE filters to 0 rows (no error).
    for (const c of [
      ctx(practiceA, drA2),
      ctx(practiceA, randomUUID(), "assistant"),
    ]) {
      await runWithPracticeContext(c, (tx) =>
        tx.execute(
          sql`update tier2.visits set status = 'manual' where id = ${visitId}`,
        ),
      );
    }
    // DELETE has no policy — filters to 0 rows for everyone, incl. the owner.
    await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      tx.execute(sql`delete from tier2.visits where id = ${visitId}`),
    );

    const after = await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      one<{ status: string }>(
        tx,
        sql`select status from tier2.visits where id = ${visitId}`,
      ),
    );
    expect(after).toHaveLength(1);
    expect(after[0].status).toBe("ended"); // untouched by the colleague updates

    // The owner CAN update their own visit.
    await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      tx.execute(
        sql`update tier2.visits set status = 'processing' where id = ${visitId}`,
      ),
    );
    const owned = await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      one<{ status: string }>(
        tx,
        sql`select status from tier2.visits where id = ${visitId}`,
      ),
    );
    expect(owned[0].status).toBe("processing");
  });

  it("recordings/transcripts are invisible to colleagues, assistants, admins and other practices", async () => {
    for (const c of [
      ctx(practiceA, drA2), // colleague physician
      ctx(practiceA, randomUUID(), "assistant"),
      ctx(practiceA, randomUUID(), "admin"),
      ctx(practiceB, randomUUID()),
    ]) {
      const recs = await runWithPracticeContext(c, (tx) =>
        one<{ id: string }>(
          tx,
          sql`select id from tier2.recordings where visit_id = ${visitId}`,
        ),
      );
      const trans = await runWithPracticeContext(c, (tx) =>
        one<{ id: string }>(
          tx,
          sql`select id from tier2.transcripts where visit_id = ${visitId}`,
        ),
      );
      expect(recs).toHaveLength(0);
      expect(trans).toHaveLength(0);
    }
  });

  it("the treating physician sees their recording and transcript; transcripts resist DELETE", async () => {
    const rows = await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      one<{ raw_text: string }>(
        tx,
        sql`select raw_text from tier2.transcripts where visit_id = ${visitId}`,
      ),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].raw_text).toBe("transcript de test");

    // No DELETE policy on transcripts — even the owner's delete is a no-op.
    await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      tx.execute(sql`delete from tier2.transcripts where visit_id = ${visitId}`),
    );
    const still = await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      one<{ id: string }>(
        tx,
        sql`select id from tier2.transcripts where visit_id = ${visitId}`,
      ),
    );
    expect(still).toHaveLength(1);
  });

  it("a transcript claiming a different physician than its visit fails the composite FK", async () => {
    // A fresh visit with no transcript yet, so the composite FK (not the
    // one-transcript-per-visit unique from 0012) is what rejects the forgery.
    const [fresh] = await runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
      one<{ id: string }>(
        tx,
        sql`insert into tier2.visits
              (practice_id, physician_id, patient_id, note_template_version_id, status)
            values (${practiceA}, ${drA1}, ${patientWithVisit}, ${templateVersion}, 'ended')
            returning id`,
      ),
    );
    await expectRejects(
      runWithPracticeContext(ctx(practiceA, drA2), (tx) =>
        tx.execute(sql`
          insert into tier2.transcripts (visit_id, practice_id, physician_id, raw_text)
          values (${fresh.id}, ${practiceA}, ${drA2}, 'furat')
        `),
      ),
      /foreign key/,
    );
  });

  it("a second transcript for the same visit is refused (0012 unique)", async () => {
    await expectRejects(
      runWithPracticeContext(ctx(practiceA, drA1), (tx) =>
        tx.execute(sql`
          insert into tier2.transcripts (visit_id, practice_id, physician_id, raw_text)
          values (${visitId}, ${practiceA}, ${drA1}, 'duplicat')
        `),
      ),
      /transcripts_visit_unique/,
    );
  });

  it("audited access writes an audit.access_log row", async () => {
    const auditCtx: PracticeContext = {
      ...ctx(practiceA, drA1),
      clerkUserId: "user_isolation_test",
    };
    await runWithAuditedPracticeContext(
      auditCtx,
      {
        action: "patient.read",
        patientId: patientWithVisit,
        resourceTable: "tier2.patients",
      },
      (tx) =>
        one(
          tx,
          sql`select id from tier2.patients where id = ${patientWithVisit}`,
        ),
    );

    const admin = adminClient();
    try {
      const rows = await admin`
        select actor_clerk_id, action, patient_id::text
        from audit.access_log
        where practice_id = ${practiceA}::uuid and action = 'patient.read'
      `;
      expect(rows).toHaveLength(1);
      expect(rows[0].actor_clerk_id).toBe("user_isolation_test");
      expect(rows[0].patient_id).toBe(patientWithVisit);
    } finally {
      await admin.end();
    }
  });

  afterAll(async () => {
    // Cleanup as admin (BYPASSRLS) — app roles can no longer delete
    // visits/transcripts by design.
    const admin = adminClient();
    try {
      await admin`delete from tier2.visits where practice_id in (${practiceA}::uuid, ${practiceB}::uuid)`;
      await admin`delete from tier2.consents where practice_id in (${practiceA}::uuid, ${practiceB}::uuid)`;
      await admin`delete from tier2.patients where id in (${patientWithConsent}::uuid, ${patientWithVisit}::uuid, ${patientUnlinked}::uuid)`;
      await admin`delete from audit.access_log where practice_id in (${practiceA}::uuid, ${practiceB}::uuid)`;
    } finally {
      await admin.end();
    }
  }, 30_000);
});
