import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { listAllergiesForPrescribing } from "@/features/patients/server/allergies";
import {
  declareAllergy,
  declareHistoryItem,
  declareMedication,
  declareSupplement,
  grantConsent,
  proposeUpdate,
  revokeConsent,
} from "@/features/portal/server/declarations";
import type { PracticeContext } from "@/lib/auth/context";
import {
  runWithPatientContext,
  runWithPracticeContext,
  type PatientPortalContext,
} from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// W10 acceptance (spec Phase J gate, :1160): "declarations land as
// patient_declared and unconfirmed; a declared allergy is visible at
// prescribing while unconfirmed; no portal input reaches a clinical field
// without confirmation; per-practice isolation holds."
//
// ⚠️ THE LAST GROUP IS THE ONE THAT MATTERS. §10.3's "does not write to visit_*
// clinical fields" is enforced by the ABSENCE of a portal RLS arm, not by a
// check — so the only way to know it holds is to try, under a real patient
// context, against a real database.

let practiceA = "";
let practiceB = "";
let patientId = "";
let visitId = "";
const clerkUserId = `user_portal_${randomUUID().slice(0, 12)}`;
const physicianId = randomUUID();

const portalCtx: PatientPortalContext = { clerkUserId };
const practiceCtx = (id: string): PracticeContext => ({
  practiceId: id,
  memberId: physicianId,
  isAdmin: false,
  clinicalRole: "physician",
});

describe("W10 — portal declarations", () => {
  beforeAll(async () => {
    const [a] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_portal_a_${randomUUID().slice(0, 10)}`,
        name: "Cabinet A",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    const [b] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_portal_b_${randomUUID().slice(0, 10)}`,
        name: "Cabinet B",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    practiceA = a.id;
    practiceB = b.id;
    patientId = randomUUID();

    await runWithPracticeContext(practiceCtx(practiceA), async (tx) => {
      await tx.execute(sql`
        insert into tier2.patients
          (id, full_name, created_by_practice_id, clerk_user_id)
        values (${patientId}, 'Pacient Portal', ${practiceA}, ${clerkUserId})
      `);
      const rows = (await tx.execute(sql`
        insert into tier2.visits
          (practice_id, physician_id, patient_id, note_template_version_id, status)
        values (${practiceA}, ${physicianId}, ${patientId}, ${randomUUID()}, 'draft_ready')
        returning id
      `)) as unknown as { id: string }[];
      visitId = rows[0].id;
    });
  });

  // -------------------------------------------------------------------------
  // 🔴 The Phase J gate
  // -------------------------------------------------------------------------

  it("🔴 a declared allergy lands unconfirmed AND reaches prescribing", async () => {
    // The deliberate exception (§10.3): "a declared allergy is surfaced at
    // prescribing while still unconfirmed, visibly marked as such. Safety
    // signals are not gated behind confirmation."
    const declared = await declareAllergy(portalCtx, {
      practiceId: practiceA,
      selection: "atc_J01C",
      label: "Peniciline",
      reaction: "erupție cutanată",
    });
    expect(declared.ok).toBe(true);

    const rows = await runWithPracticeContext(practiceCtx(practiceA), async (tx) =>
      (await tx.execute(sql`
        select source, confirmed_by, confirmed_at, allergen_code
        from tier2.patient_allergy where patient_id = ${patientId}
      `)) as unknown as {
        source: string;
        confirmed_by: string | null;
        confirmed_at: string | null;
        allergen_code: string;
      }[],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].source).toBe("patient_declared");
    expect(rows[0].confirmed_by).toBeNull();
    expect(rows[0].confirmed_at).toBeNull();

    // 🔴 And it IS at prescribing, unconfirmed. listAllergiesForPrescribing has
    // no confirmed_at predicate and must never grow one.
    const atPrescribing = await listAllergiesForPrescribing(
      practiceCtx(practiceA),
      patientId,
    );
    const declaredRow = atPrescribing.find((a) => a.allergenCode === "atc_J01C");
    expect(declaredRow).toBeDefined();
    // `confirmed: false` is what drives the "declarat de pacient, neconfirmat"
    // marker — §10.3 requires the signal to be VISIBLE as unconfirmed, not
    // merely present.
    expect(declaredRow!.confirmed).toBe(false);
    expect(declaredRow!.source).toBe("patient_declared");
    // Readable, not a raw code, on a banner a physician has seconds to scan.
    expect(declaredRow!.allergenText).toBe("Peniciline");
  });

  it("🔴 a portal INSERT claiming physician confirmation is refused", async () => {
    // The 0070 policy pins source and confirmed_by IN THE POLICY, not only in
    // the application — because an application is a place to forget.
    let error = "";
    try {
      await runWithPatientContext(portalCtx, (tx) =>
        tx.execute(sql`
          insert into tier2.patient_allergy
            (patient_id, practice_id, allergen_code, status, source,
             confirmed_by, confirmed_at)
          values (${patientId}, ${practiceA}, 'atc_FAKE', 'active',
                  'physician', ${physicianId}, now())
        `),
      );
    } catch (err) {
      let cur: unknown = err;
      while (cur instanceof Error) {
        error += ` ${cur.message}`;
        cur = cur.cause;
      }
    }
    expect(error).toMatch(/row-level security|policy/i);
  });

  it("the free-text escape hatch stays visibly uncoded", async () => {
    // §10.2: declarations come from controlled lists, "except through the
    // marked 'other, specify' escape hatch". An uncoded entry must never be
    // auto-mapped to a near match the patient did not choose.
    const declared = await declareAllergy(portalCtx, {
      practiceId: practiceA,
      selection: "free:polen de mesteacăn",
    });
    expect(declared.ok).toBe(true);

    const rows = await runWithPracticeContext(practiceCtx(practiceA), async (tx) =>
      (await tx.execute(sql`
        select allergen_code, allergen_text from tier2.patient_allergy
        where patient_id = ${patientId} and allergen_code is null
      `)) as unknown as { allergen_code: string | null; allergen_text: string }[],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].allergen_code).toBeNull();
    expect(rows[0].allergen_text).toBe("polen de mesteacăn");
  });

  it("history, medication and supplement declarations all land unconfirmed", async () => {
    expect(
      (await declareHistoryItem(portalCtx, {
        practiceId: practiceA,
        category: "personal_pathological",
        selection: "cond_hta",
        description: "Hipertensiune arterială",
      })).ok,
    ).toBe(true);
    expect(
      (await declareMedication(portalCtx, {
        practiceId: practiceA,
        name: "Bisoprolol",
        dose: "5 mg",
      })).ok,
    ).toBe(true);
    expect(
      (await declareSupplement(portalCtx, {
        practiceId: practiceA,
        name: "Vitamina D",
      })).ok,
    ).toBe(true);

    const check = await runWithPracticeContext(practiceCtx(practiceA), async (tx) => {
      const hist = (await tx.execute(sql`
        select source, confirmed_by from tier2.patient_history_item
        where patient_id = ${patientId}
      `)) as unknown as { source: string; confirmed_by: string | null }[];
      const med = (await tx.execute(sql`
        select source, confirmed_by from tier2.patient_medication
        where patient_id = ${patientId}
      `)) as unknown as { source: string; confirmed_by: string | null }[];
      const supp = (await tx.execute(sql`
        select source from tier2.patient_supplement where patient_id = ${patientId}
      `)) as unknown as { source: string }[];
      return { hist, med, supp };
    });
    expect(check.hist[0].source).toBe("patient_declared");
    expect(check.hist[0].confirmed_by).toBeNull();
    expect(check.med[0].source).toBe("patient_declared");
    expect(check.med[0].confirmed_by).toBeNull();
    expect(check.supp[0].source).toBe("patient_declared");
  });

  // -------------------------------------------------------------------------
  // 🔴 "No portal input reaches a clinical field"
  // -------------------------------------------------------------------------

  it("🔴 a patient cannot write ANY clinical field — the arm does not exist", async () => {
    // §10.3's core boundary. Enforced by the ABSENCE of a portal RLS policy on
    // each of these, so a portal request has nothing to match. RLS is
    // deny-by-default: there is no code path to review because there is none.
    const attempts: { table: string; run: () => Promise<unknown> }[] = [
      {
        table: "visit_note_field",
        run: () =>
          runWithPatientContext(portalCtx, (tx) =>
            tx.execute(sql`
              insert into tier2.visit_note_field
                (visit_id, practice_id, physician_id, field_key, field_type, value_text)
              values (${visitId}, ${practiceA}, ${physicianId}, 'motiv', 'text', 'inserat de pacient')
            `),
          ),
      },
      {
        table: "visit_vitals",
        run: () =>
          runWithPatientContext(portalCtx, (tx) =>
            tx.execute(sql`
              insert into tier2.visit_vitals (visit_id, practice_id, patient_id, systolic_mmhg)
              values (${visitId}, ${practiceA}, ${patientId}, 120)
            `),
          ),
      },
      {
        table: "visit_diagnosis",
        run: () =>
          runWithPatientContext(portalCtx, (tx) =>
            tx.execute(sql`
              insert into tier2.visit_diagnosis
                (visit_id, practice_id, icd10_code, icd10_label, rank)
              values (${visitId}, ${practiceA}, 'J45.9', 'Astm', 'principal')
            `),
          ),
      },
      {
        table: "notes",
        run: () =>
          runWithPatientContext(portalCtx, (tx) =>
            tx.execute(sql`
              insert into tier2.notes
                (visit_id, practice_id, physician_id, patient_id,
                 template_version_id, fields, icd10_codes, confirmed_by)
              values (${visitId}, ${practiceA}, ${physicianId}, ${patientId},
                      ${randomUUID()}, '{}'::jsonb, '{}', ${physicianId})
            `),
          ),
      },
    ];

    for (const attempt of attempts) {
      let error = "";
      try {
        await attempt.run();
      } catch (err) {
        let cur: unknown = err;
        while (cur instanceof Error) {
          error += ` ${cur.message}`;
          cur = cur.cause;
        }
      }
      expect(error, `${attempt.table} must refuse a portal write`).not.toBe("");
    }
  });

  it("🔴 a patient cannot READ the clinical note either", async () => {
    // §10.1: "Deliberately not exposed by default: the raw clinical note text,
    // internal annotations, and unconfirmed drafts." The right of access is
    // served by a documented export request, not by streaming raw notes.
    await runWithPracticeContext(practiceCtx(practiceA), (tx) =>
      tx.execute(sql`
        insert into tier2.visit_note_field
          (visit_id, practice_id, physician_id, field_key, field_type, value_text)
        values (${visitId}, ${practiceA}, ${physicianId}, 'motiv', 'text', 'text clinic')
      `),
    );

    const rows = await runWithPatientContext(portalCtx, async (tx) =>
      (await tx.execute(sql`
        select id from tier2.visit_note_field where visit_id = ${visitId}
      `)) as unknown as { id: string }[],
    );
    expect(rows).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // Proposals, consents, isolation
  // -------------------------------------------------------------------------

  it("🔴 a demographics change is a PROPOSAL, never a direct write", async () => {
    // Identity is what every other record is keyed to; a patient editing their
    // own CNP in place could silently re-point their entire record.
    const proposed = await proposeUpdate(portalCtx, {
      practiceId: practiceA,
      target: "demographics",
      payload: { cnp: "1900101123456" },
    });
    expect(proposed.ok).toBe(true);

    const rows = await runWithPracticeContext(practiceCtx(practiceA), async (tx) =>
      (await tx.execute(sql`
        select status, reviewed_by, target from tier2.patient_proposed_update
        where patient_id = ${patientId}
      `)) as unknown as {
        status: string;
        reviewed_by: string | null;
        target: string;
      }[],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("pending");
    expect(rows[0].reviewed_by).toBeNull();
  });

  it("a patient cannot decide their own proposal", async () => {
    // Either it raises or it matches no row — both mean refused, and the
    // assertion below is on the OUTCOME rather than on which of the two
    // happened, because RLS legitimately produces either depending on whether
    // a USING or a WITH CHECK arm is missing.
    await runWithPatientContext(portalCtx, (tx) =>
      tx.execute(sql`
        update tier2.patient_proposed_update
        set status = 'accepted', reviewed_by = ${physicianId}, reviewed_at = now()
        where patient_id = ${patientId}
      `),
    ).catch(() => undefined);
    const rows = await runWithPracticeContext(practiceCtx(practiceA), async (tx) =>
      (await tx.execute(sql`
        select status from tier2.patient_proposed_update where patient_id = ${patientId}
      `)) as unknown as { status: string }[],
    );
    expect(rows.every((r) => r.status === "pending")).toBe(true);
  });

  it("grant then revoke a consent — withdrawal needs no permission", async () => {
    // GDPR Art. 7(3): withdrawal must be as easy as granting was. No
    // confirmation step, no reason, and no path by which the practice refuses.
    expect(
      (await grantConsent(portalCtx, {
        practiceId: practiceA,
        kind: "gdpr_contact",
      })).ok,
    ).toBe(true);

    const revoked = await revokeConsent(portalCtx, {
      practiceId: practiceA,
      kind: "gdpr_contact",
    });
    expect(revoked.ok).toBe(true);
    if (!revoked.ok) return;
    expect(revoked.revoked).toBe(1);

    const rows = await runWithPracticeContext(practiceCtx(practiceA), async (tx) =>
      (await tx.execute(sql`
        select method, revoked_at from tier2.consents where patient_id = ${patientId}
      `)) as unknown as { method: string; revoked_at: string | null }[],
    );
    // 🔴 method pinned to 'portal' by the policy: a remote grant must not be
    // able to record itself as an in-office signature.
    expect(rows[0].method).toBe("portal");
    expect(rows[0].revoked_at).not.toBeNull();
  });

  it("🔴 per-practice isolation: practice B sees none of A's declarations", async () => {
    // §10.3: "A patient attending several practices sees a per-practice view;
    // practices do not see each other's content."
    const rows = await runWithPracticeContext(practiceCtx(practiceB), async (tx) =>
      (await tx.execute(sql`
        select id from tier2.patient_allergy where patient_id = ${patientId}
      `)) as unknown as { id: string }[],
    );
    expect(rows).toHaveLength(0);
  });

  it("another patient's portal session sees nothing of this one", async () => {
    const otherClerk = `user_other_${randomUUID().slice(0, 12)}`;
    const otherId = randomUUID();
    await runWithPracticeContext(practiceCtx(practiceA), (tx) =>
      tx.execute(sql`
        insert into tier2.patients
          (id, full_name, created_by_practice_id, clerk_user_id)
        values (${otherId}, 'Alt pacient', ${practiceA}, ${otherClerk})
      `),
    );

    const rows = await runWithPatientContext(
      { clerkUserId: otherClerk },
      async (tx) =>
        (await tx.execute(sql`
          select id from tier2.patient_allergy where patient_id = ${patientId}
        `)) as unknown as { id: string }[],
    );
    expect(rows).toHaveLength(0);
  });
});
