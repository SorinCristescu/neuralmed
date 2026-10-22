import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import {
  listPendingProposals,
  listUnconfirmedDeclarations,
  reviewProposalForContext,
} from "@/features/patients/server/declarations-review";
import {
  declareAllergy,
  grantConsent,
  proposeUpdate,
} from "@/features/portal/server/declarations";
import { listMyDeclarations } from "@/features/portal/server/my-record";
import {
  listPortalPractices,
  patientIsAtPractice,
} from "@/features/portal/server/practices";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithPracticeContext,
  type PatientPortalContext, runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// W10 UI (plan phase C). The practice-scoping boundary and the staff review
// path that did not exist.
//
// ⚠️ THE FIRST GROUP IS THE POINT OF THIS FILE. The 0070 portal INSERT policies
// scope by PATIENT, not by practice — so without the practices.ts check a
// patient could inject a declaration into a practice they have never visited,
// and (worse) grant that practice a consent, which is one of the four branches
// of tier2.patient_visible() and would MANUFACTURE visibility of themselves.

let practiceA = "";
let practiceB = "";
let physicianId = "";
const patientId = randomUUID();
const clerkUserId = `user_decl_${randomUUID().slice(0, 12)}`;

const portalCtx: PatientPortalContext = { clerkUserId };
const ctxFor = (id: string, member: string): PracticeContext => ({
  practiceId: id,
  memberId: member,
  isAdmin: false,
  clinicalRole: "physician",
});

describe("W10 UI — portal practice scoping and staff review", () => {
  beforeAll(async () => {
    const mk = async (name: string) => {
      const [p] = await db1
        .insert(practices)
        .values({
          clerkOrgId: `org_decl_${randomUUID().slice(0, 10)}`,
          name,
          specialty: "cardiologie",
        })
        .returning({ id: practices.id });
      return p.id;
    };
    practiceA = await mk("Cabinet A");
    practiceB = await mk("Cabinet B");

    const [doc] = await db1
      .insert(members)
      .values({
        practiceId: practiceA,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. A",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });
    physicianId = doc.id;

    // The patient is registered at A only. B has never seen them.
    await runWithPracticeContext(ctxFor(practiceA, physicianId), (tx) =>
      tx.execute(sql`
        insert into tier2.patients
          (id, full_name, created_by_practice_id, clerk_user_id)
        values (${patientId}, 'Pacient Declarații', ${practiceA}, ${clerkUserId})
      `),
    );
  });

  // -------------------------------------------------------------------------
  // 🔴 The practice-scoping boundary
  // -------------------------------------------------------------------------

  it("lists only the practices the patient is actually engaged with", async () => {
    const list = await listPortalPractices(portalCtx);
    expect(list.map((p) => p.id)).toEqual([practiceA]);
    expect(list.map((p) => p.id)).not.toContain(practiceB);
  });

  it("🔴 rejects a practice the patient has never visited", async () => {
    expect(await patientIsAtPractice(portalCtx, practiceA)).toBe(true);
    // The check the action layer runs before every write. Without it the RLS
    // policy would happily accept practiceB, because it scopes by patient.
    expect(await patientIsAtPractice(portalCtx, practiceB)).toBe(false);
  });

  it("🔴 the DATABASE refuses it too, not just the application (0073)", async () => {
    // This test previously asserted the OPPOSITE — that RLS accepted a
    // declaration for an unrelated practice, and only the application-layer
    // check in declaration-actions.ts stood in the way. Having measured the
    // gap, 0073 closed it: tier2.portal_patient_at_practice() now gates every
    // portal INSERT.
    //
    // 🔴 The consent case was the sharp one. tier2.consents is a branch of
    // patient_visible(), so granting one to an arbitrary practice would have
    // MANUFACTURED visibility of the patient to a cabinet that never treated
    // them — not merely added a row.
    const injected = await declareAllergy(portalCtx, {
      practiceId: practiceB,
      selection: "free:test-injection",
    });
    expect(injected.ok).toBe(false);

    const [otherDoc] = await db1
      .insert(members)
      .values({
        practiceId: practiceB,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. B",
        specialty: "cardiologie",
      })
      .returning({ id: members.id });

    const seen = await runWithPracticeContext(
      ctxFor(practiceB, otherDoc.id),
      async (tx) =>
        (await tx.execute(sql`
          select id from tier2.patient_allergy
          where patient_id = ${patientId} and practice_id = ${practiceB}
        `)) as unknown as { id: string }[],
    );
    expect(seen).toHaveLength(0);
  });

  it("🔴 a consent cannot be granted to an unrelated practice", async () => {
    // The visibility-manufacturing path, closed at the database.
    const granted = await grantConsent(portalCtx, {
      practiceId: practiceB,
      kind: "gdpr_contact",
    });
    expect(granted.ok).toBe(false);
  });

  // -------------------------------------------------------------------------
  // The patient's own view
  // -------------------------------------------------------------------------

  it("a declaration reads back with its unconfirmed marker", async () => {
    const declared = await declareAllergy(portalCtx, {
      practiceId: practiceA,
      selection: "free:polen",
      reaction: "strănut",
    });
    expect(declared.ok).toBe(true);

    const mine = await listMyDeclarations(portalCtx);
    const allergy = mine.allergies.find((a) => a.label === "polen");
    expect(allergy).toBeDefined();
    // 🔴 §10.3's honesty rule: presenting it as settled record would
    // misrepresent what the practice holds.
    expect(allergy!.confirmed).toBe(false);
    expect(allergy!.practiceId).toBe(practiceA);
  });

  // -------------------------------------------------------------------------
  // 🔴 C2 — the staff side that did not exist
  // -------------------------------------------------------------------------

  it("the physician sees the unconfirmed declaration", async () => {
    const items = await listUnconfirmedDeclarations(
      ctxFor(practiceA, physicianId),
      patientId,
    );
    expect(items.some((i) => i.kind === "allergy" && i.label === "polen")).toBe(true);
  });

  it("a proposal lands pending and is visible to the practice", async () => {
    const proposed = await proposeUpdate(portalCtx, {
      practiceId: practiceA,
      target: "demographics",
      payload: { cnp: "1900101123456" },
    });
    expect(proposed.ok).toBe(true);

    const pending = await listPendingProposals(
      ctxFor(practiceA, physicianId),
      patientId,
    );
    expect(pending).toHaveLength(1);
    expect(pending[0].target).toBe("demographics");
  });

  it("🔴 a rejection without a reason is refused", async () => {
    // "Rejected" with no reason is indistinguishable from "ignored" to the
    // patient who asked — and they are told the outcome.
    const [proposal] = await listPendingProposals(
      ctxFor(practiceA, physicianId),
      patientId,
    );
    const refused = await reviewProposalForContext(ctxFor(practiceA, physicianId), {
      proposalId: proposal.id,
      decision: "rejected",
    });
    expect(refused.ok).toBe(false);

    const accepted = await reviewProposalForContext(ctxFor(practiceA, physicianId), {
      proposalId: proposal.id,
      decision: "rejected",
      note: "CNP-ul din dosar este corect, verificat cu actul de identitate.",
    });
    expect(accepted.ok).toBe(true);

    // And it leaves the pending queue.
    expect(
      await listPendingProposals(ctxFor(practiceA, physicianId), patientId),
    ).toHaveLength(0);
  });

  it("accepting a questionnaire proposal writes identity and a new insurance row", async () => {
    await proposeUpdate(portalCtx, {
      practiceId: practiceA,
      target: "demographics",
      payload: {
        source: "intake",
        sex: "F",
        addressLine: "Str. Exemplu 1",
        addressCity: "Cluj-Napoca",
        insurance: { insured: "da", category: "3", validTo: "2026-12-31" },
      },
    });
    const pending = await listPendingProposals(ctxFor(practiceA, physicianId), patientId);
    const proposal = pending.find((p) => (p.payload as { source?: string }).source === "intake")!;
    const result = await reviewProposalForContext(ctxFor(practiceA, physicianId), {
      proposalId: proposal.id,
      decision: "accepted",
    });
    expect(result).toMatchObject({ ok: true, applied: 6 });

    const [row] = await runWithAuditedSystemContext(
      practiceA,
      { action: "patient.read", resourceTable: "tier2.patients", patientId },
      async (tx) =>
        (await tx.execute(sql`
          select p.sex, p.address_line, p.address_city,
                 (select category from tier2.patient_insurance i
                   where i.patient_id = p.id and i.practice_id = ${practiceA}
                   order by recorded_at desc limit 1) as category
          from tier2.patients p where p.id = ${patientId}
        `)) as unknown as { sex: string; address_line: string; address_city: string; category: string }[],
    );
    expect(row).toEqual({ sex: "F", address_line: "Str. Exemplu 1", address_city: "Cluj-Napoca", category: "3" });
  });

  it("a proposal with an invalid value is refused whole", async () => {
    await proposeUpdate(portalCtx, {
      practiceId: practiceA,
      target: "demographics",
      payload: { source: "intake", sex: "X", addressCity: "Iași" },
    });
    const pending = await listPendingProposals(ctxFor(practiceA, physicianId), patientId);
    const bad = pending.find((p) => (p.payload as { sex?: string }).sex === "X")!;
    const result = await reviewProposalForContext(ctxFor(practiceA, physicianId), { proposalId: bad.id, decision: "accepted" });
    expect(result.ok).toBe(false);
    expect(await listPendingProposals(ctxFor(practiceA, physicianId), patientId)).toContainEqual(
      expect.objectContaining({ id: bad.id }),
    );
  });

  it("another practice cannot review this practice's proposals", async () => {
    await proposeUpdate(portalCtx, {
      practiceId: practiceA,
      target: "medication",
      payload: { name: "test" },
    });
    const [proposal] = await listPendingProposals(
      ctxFor(practiceA, physicianId),
      patientId,
    );

    const [otherDoc] = await db1
      .select({ id: members.id })
      .from(members)
      .where(sql`${members.practiceId} = ${practiceB}`)
      .limit(1);

    const refused = await reviewProposalForContext(
      ctxFor(practiceB, otherDoc.id),
      { proposalId: proposal.id, decision: "accepted" },
    );
    expect(refused.ok).toBe(false);
  });
});
