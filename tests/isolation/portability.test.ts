import { createHash, randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  grantAccess,
  linkAdditionalPractice,
  listForeignSummariesForContext,
  listGrants,
  listLinkedPractices,
  revokeGrant,
  syncAccountLinks,
} from "@/features/portability/server/portability";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";
import {
  runWithAuditedPatientContext,
  runWithPatientContext,
  runWithPracticeContext,
  type PatientPortalContext,
} from "@/lib/db/session";

// W6 — the portability proofs (TASK-118/119/120): single-row auto-bind,
// CNP-verified additional links with audited failures + daily rate limit,
// grants that gate cross-org summary reads (no grant → zero rows;
// revocation immediate), audit rows carrying BOTH practice ids, and the
// portal's cross-practice visibility.
//
// Since ADR-0002 (ticket #83) records on the account's verified EMAIL link at
// every cabinet by themselves (portal-link-answers.test.ts). The CNP-verified
// link stays for records the account reaches by its verified PHONE only, so
// this suite shares a phone across the three practices.

const tel = `+407${String(Math.floor(Math.random() * 1e8)).padStart(8, "0")}`;
const clerkId = `user_portab_${randomUUID().slice(0, 8)}`;
const CNP_B = "1960101223344";
const CNP_C = "2841203334455";

const drA = randomUUID();
const drB = randomUUID();

let practiceA = "";
let practiceB = "";
let practiceC = "";
let patientA = "";
let patientB = "";
let patientC = "";

const portal: PatientPortalContext = {
  clerkUserId: clerkId,
  phone: tel,
  phoneHash: createHash("sha256").update(tel).digest("hex"),
};

const drCtx = (practiceId: string, memberId: string): PracticeContext => ({
  practiceId,
  memberId,
  isAdmin: false,
  clinicalRole: "physician",
});

async function seedPractice(name: string): Promise<string> {
  const [p] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
      name,
      specialty: "general",
    })
    .returning({ id: practices.id });
  return p.id;
}

async function seedPatient(
  practiceId: string,
  physician: string,
  cnp: string | null,
  createdDaysAgo: number,
): Promise<string> {
  const id = randomUUID();
  await runWithPracticeContext(drCtx(practiceId, physician), (tx) =>
    tx.execute(sql`
      insert into tier2.patients
        (id, full_name, phone, cnp, created_by_practice_id, created_at)
      values (${id}, 'Pacient Portabil', ${tel}, ${cnp}, ${practiceId},
              now() - make_interval(days => ${createdDaysAgo}))
    `),
  );
  return id;
}

async function seedSummary(
  practiceId: string,
  physician: string,
  patientId: string,
  text: string,
) {
  const [template] = await db1
    .insert(formTemplates)
    .values({
      practiceId,
      kind: "clinical_note",
      name: `Notă ${text.slice(0, 8)}`,
      status: "active",
      currentVersion: 1,
    })
    .returning({ id: formTemplates.id });
  const [v1] = await db1
    .insert(formTemplateVersions)
    .values({
      templateId: template.id,
      version: 1,
      schema: { title: "v1", locale: "ro", fields: [] },
      publishedAt: new Date(),
    })
    .returning({ id: formTemplateVersions.id });

  await runWithPracticeContext(drCtx(practiceId, physician), async (tx) => {
    const visitId = randomUUID();
    const noteId = randomUUID();
    await tx.execute(sql`
      insert into tier2.visits
        (id, practice_id, patient_id, physician_id, note_template_version_id, status)
      values (${visitId}, ${practiceId}, ${patientId}, ${physician}, ${v1.id}, 'confirmed')
    `);
    await tx.execute(sql`
      insert into tier2.notes
        (id, visit_id, practice_id, physician_id, patient_id, template_version_id,
         fields, confirmed_by)
      values (${noteId}, ${visitId}, ${practiceId}, ${physician}, ${patientId},
              ${v1.id}, '{}'::jsonb, ${physician})
    `);
    await tx.execute(sql`
      insert into tier2.visit_summaries
        (visit_id, note_id, practice_id, physician_id, patient_id, summary)
      values (${visitId}, ${noteId}, ${practiceId}, ${physician}, ${patientId}, ${text})
    `);
  });
}

describe("cross-org portability", () => {
  it("seeds three practices sharing one patient phone", async () => {
    practiceA = await seedPractice("Cabinet Portab A");
    practiceB = await seedPractice("Cabinet Portab B");
    practiceC = await seedPractice("Cabinet Portab C");
    patientA = await seedPatient(practiceA, drA, null, 30);
    patientB = await seedPatient(practiceB, drB, CNP_B, 10);
    patientC = await seedPatient(practiceC, randomUUID(), CNP_C, 5);

    await seedSummary(practiceA, drA, patientA, "Rezumat A1: control cardiologic.");
    await seedSummary(practiceA, drA, patientA, "Rezumat A2: analize în limite.");
    await seedSummary(practiceB, drB, patientB, "Rezumat B1: consult dermatologic.");
    expect(practiceA && patientC).toBeTruthy();
  });

  it("first portal sign-in binds exactly ONE row (the oldest) — never all matches", async () => {
    const resolved = await runWithAuditedPatientContext(
      portal,
      { action: "patient.read", resourceTable: "tier2.patients" },
      async (_tx, patient) => patient,
    );
    expect(resolved?.id).toBe(patientA);

    const bound = await runWithPatientContext(portal, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patients where clerk_user_id = ${clerkId}
      `)) as unknown as { id: string }[],
    );
    expect(bound.map((b) => b.id)).toEqual([patientA]);
    await syncAccountLinks(portal);
  });

  it("linking an additional practice needs the CNP; failures audit and rate-limit", async () => {
    const wrong1 = await linkAdditionalPractice(portal, { cnp: "1111111111111" });
    expect(wrong1).toEqual({ ok: false, reason: "cnp_mismatch" });
    const wrong2 = await linkAdditionalPractice(portal, { cnp: "2222222222222" });
    expect(wrong2).toEqual({ ok: false, reason: "cnp_mismatch" });

    // The failures are in the accountability record.
    const failures = (await db1.execute(sql`
      select count(*)::int as n from audit.access_log
      where actor_clerk_id = ${clerkId} and action = 'link_attempt.write'
    `)) as unknown as { n: number }[];
    expect(failures[0].n).toBe(2);

    // Correct CNP links practice B (and only B).
    const linked = await linkAdditionalPractice(portal, { cnp: CNP_B });
    expect(linked).toEqual({ ok: true, practiceId: practiceB });

    const bound = await runWithPatientContext(portal, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patients where clerk_user_id = ${clerkId} order by created_at
      `)) as unknown as { id: string }[],
    );
    expect(bound.map((b) => b.id)).toEqual([patientA, patientB]);

    // Third failure (C's row remains a candidate) → the daily limit trips.
    const wrong3 = await linkAdditionalPractice(portal, { cnp: "3333333333333" });
    expect(wrong3).toEqual({ ok: false, reason: "cnp_mismatch" });
    const limited = await linkAdditionalPractice(portal, { cnp: CNP_C });
    expect(limited).toEqual({ ok: false, reason: "rate_limited" });
  });

  it("PORTAL sees the cross-practice record through the updated policies", async () => {
    const summaries = await runWithPatientContext(portal, async (tx) =>
      (await tx.execute(sql`
        select practice_id from tier2.visit_summaries order by created_at
      `)) as unknown as { practice_id: string }[],
    );
    const byPractice = new Set(summaries.map((s) => s.practice_id));
    expect(byPractice.has(practiceA)).toBe(true);
    expect(byPractice.has(practiceB)).toBe(true);
  });

  it("NO GRANT → practice B reads ZERO foreign rows", async () => {
    const foreign = await listForeignSummariesForContext(
      drCtx(practiceB, drB),
      { patientId: patientB },
    );
    expect(foreign).toHaveLength(0);
  });

  it("a grant opens EXACTLY the granted lane; audit carries both practices", async () => {
    const linkedPractices = await listLinkedPractices(portal);
    expect(linkedPractices.map((p) => p.practiceId).sort()).toEqual(
      [practiceA, practiceB].sort(),
    );

    const granted = await grantAccess(portal, {
      grantorPracticeId: practiceA,
      granteePracticeId: practiceB,
    });
    expect(granted.ok).toBe(true);

    const foreign = await listForeignSummariesForContext(
      drCtx(practiceB, drB),
      { patientId: patientB },
    );
    expect(foreign).toHaveLength(2);
    expect(foreign.every((f) => f.grantorPracticeName === "Cabinet Portab A")).toBe(true);
    expect(foreign.some((f) => f.summary.includes("Rezumat A1"))).toBe(true);

    // The reverse direction was NOT granted: A sees nothing of B.
    const reverse = await listForeignSummariesForContext(
      drCtx(practiceA, drA),
      { patientId: patientA },
    );
    expect(reverse).toHaveLength(0);

    // Audit: grantee practice on the row, grantor as resource_id.
    const audit = (await db1.execute(sql`
      select count(*)::int as n from audit.access_log
      where practice_id = ${practiceB}
        and action = 'foreign_summary.read'
        and resource_id = ${practiceA}
    `)) as unknown as { n: number }[];
    expect(audit[0].n).toBeGreaterThanOrEqual(1);
  });

  it("a practice cannot manufacture its own grant (patient-context only)", async () => {
    await expect(
      runWithPracticeContext(drCtx(practiceB, drB), (tx) =>
        tx.execute(sql`
          insert into tier2.record_grants
            (patient_id, grantor_practice_id, grantee_practice_id)
          values (${patientB}, ${practiceB}, ${practiceA})
        `),
      ),
    ).rejects.toThrow();
  });

  it("REVOCATION cuts access immediately", async () => {
    const grants = await listGrants(portal);
    const live = grants.find((g) => !g.revoked);
    expect(live).toBeTruthy();

    const revoked = await revokeGrant(portal, { grantId: live!.id });
    expect(revoked.ok).toBe(true);

    const foreign = await listForeignSummariesForContext(
      drCtx(practiceB, drB),
      { patientId: patientB },
    );
    expect(foreign).toHaveLength(0);

    // Re-grant un-revokes the same row (history preserved, no duplicate).
    await grantAccess(portal, {
      grantorPracticeId: practiceA,
      granteePracticeId: practiceB,
    });
    const again = await listForeignSummariesForContext(
      drCtx(practiceB, drB),
      { patientId: patientB },
    );
    expect(again).toHaveLength(2);
    expect((await listGrants(portal)).filter((g) => !g.revoked)).toHaveLength(1);
  });
});
