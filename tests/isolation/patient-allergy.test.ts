import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";
import {
  confirmAllergyForContext,
  deactivateAllergyForContext,
  listAllergiesForPrescribing,
  recordAllergyForContext,
} from "@/features/patients/server/allergies";
import { projectIntakeDeclarations } from "@/features/intake/server/declarations";
import { db1 } from "@/lib/db/tier1/client";
import { runWithPracticeContext } from "@/lib/db/session";

// Patient allergies (W3, migration 0060) — the audit's headline safety gap.
//
// THE ASSERTION THAT MATTERS is "an UNCONFIRMED declaration still surfaces at
// prescribing". Spec §4.5 / §7 rule 7:
//
//   "A patient-declared allergy appears at every prescribing action, visibly
//    marked as declared-and-unconfirmed. The confirmation gate governs what
//    becomes *record*; it must never suppress a *safety signal*."
//
// This inverts the rule every other clinical table follows, which is exactly
// why it needs a test: the natural instinct while refactoring is to add
// `AND confirmed_at IS NOT NULL` for consistency, and that one predicate would
// silently hide a penicillin allergy from the physician about to prescribe.
//
// ⚠️ SPEC TENSION, recorded here because it is load-bearing. The Phase B gate
// (:1136) reads "active allergies surface at prescribing; nothing is active
// without physician confirmation" — whose second clause contradicts §4.5 and
// rule 7 for allergies specifically. §4.5 and rule 7 are explicit, reasoned,
// and stated three separate times (:733, :874, :1094); the Phase B line is a
// one-line summary of the general cumulative-record rule. The exception wins,
// and these tests encode the exception.

const practiceA = randomUUID();
const practiceB = randomUUID();
const memberA = randomUUID();
const memberB = randomUUID();
const patientId = randomUUID();

// tier1.terminology_uncoded FKs to tier1.practices, so the uncoded-entry log
// needs real practice rows even though patient_allergy.practice_id is a bare
// UUID. Creating them is also closer to how the app actually runs.
async function seedPractices(ids: string[]) {
  for (const id of ids) {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${id}, ${"org_alg_" + id.slice(0, 8)}, 'Cabinet Alergii', 'cardiologie')
      ON CONFLICT (id) DO NOTHING
    `);
  }
}

const ctx = (practiceId: string, memberId: string): PracticeContext => ({
  practiceId,
  memberId,
  isAdmin: false,
  clinicalRole: "physician",
});

describe("patient allergies (0060) — the safety signal is not gated by confirmation", () => {
  beforeAll(async () => {
    await seedPractices([practiceA, practiceB]);
    await runWithPracticeContext(ctx(practiceA, memberA), async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${patientId}, 'Pacient Alergii', ${practiceA})
      `);
    });
  });

  it("surfaces an UNCONFIRMED patient declaration at prescribing, marked as such", async () => {
    const recorded = await recordAllergyForContext(ctx(practiceA, memberA), {
      patientId,
      allergenCode: "alg.peniciline",
      allergenText: "Penicilină și antibiotice înrudite",
      allergenType: "medication",
      atcCode: "J01C",
      severity: "severe",
      source: "patient_declared",
    });
    expect(recorded.ok).toBe(true);

    const list = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    const penicillin = list.find((a) => a.allergenCode === "alg.peniciline");

    // Present...
    expect(penicillin, "an unconfirmed declaration MUST reach the prescriber").toBeDefined();
    // ...and marked, so the UI can say "declarat de pacient, neconfirmat".
    expect(penicillin!.confirmed).toBe(false);
    expect(penicillin!.source).toBe("patient_declared");
    // Coded, so a prescribed CIM code can be resolved up to the declared class.
    expect(penicillin!.atcCode).toBe("J01C");
    // Human-readable regardless of the catalogue being reachable.
    expect(penicillin!.allergenText).toContain("Penicilină");
  });

  it("still surfaces it after confirmation — confirmation changes the flag, not the visibility", async () => {
    const before = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    const target = before.find((a) => a.allergenCode === "alg.peniciline")!;

    await confirmAllergyForContext(ctx(practiceA, memberA), target.id);

    const after = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    const confirmed = after.find((a) => a.id === target.id);
    expect(confirmed).toBeDefined();
    expect(confirmed!.confirmed).toBe(true);
    expect(after).toHaveLength(before.length);
  });

  it("orders the list so the row that must not be missed cannot scroll off", async () => {
    await recordAllergyForContext(ctx(practiceA, memberA), {
      patientId,
      allergenText: "Arahide",
      allergenType: "food",
      severity: "anaphylaxis",
      source: "patient_declared",
    });
    await recordAllergyForContext(ctx(practiceA, memberA), {
      patientId,
      allergenText: "Nichel",
      allergenType: "other",
      severity: "mild",
      source: "physician",
    });

    const list = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    expect(list[0].severity).toBe("anaphylaxis");
    expect(list[list.length - 1].severity).toBe("mild");
  });

  it("refuses to deactivate without a reason (§7 rule 8, enforced in the DB)", async () => {
    const list = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    const target = list.find((a) => a.allergenText === "Nichel")!;

    const noReason = await deactivateAllergyForContext(ctx(practiceA, memberA), {
      allergyId: target.id,
      status: "resolved",
      reason: "   ",
    });
    expect(noReason.ok).toBe(false);

    // Still active — a rejected deactivation must not half-apply.
    const unchanged = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    expect(unchanged.map((a) => a.id)).toContain(target.id);
  });

  it("drops a properly deactivated allergy from the prescribing list", async () => {
    const list = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    const target = list.find((a) => a.allergenText === "Nichel")!;

    const done = await deactivateAllergyForContext(ctx(practiceA, memberA), {
      allergyId: target.id,
      status: "refuted",
      reason: "Testare alergologică negativă.",
    });
    expect(done.ok).toBe(true);

    const after = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    expect(after.map((a) => a.id)).not.toContain(target.id);
  });

  it("does not leak one practice's allergies to another (RLS)", async () => {
    // Practice B can reach the patient row (patient_visible admits it once
    // linked) but must not read A's clinical records — the same boundary
    // tier2.visits and tier2.consents hold.
    const seen = await listAllergiesForPrescribing(ctx(practiceB, memberB), patientId);
    expect(seen).toHaveLength(0);
  });

  it("keeps supplements structurally out of the prescription path", async () => {
    // Spec / medicines brief §8: a supplement is a SEPARATE entity, so it
    // cannot reach a prescription field. The guarantee is the separate table —
    // a shared table with a `kind` column would make this a convention.
    await runWithPracticeContext(ctx(practiceA, memberA), async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patient_supplement (patient_id, practice_id, free_text, source)
        VALUES (${patientId}, ${practiceA}, 'Vitamina D3 2000UI', 'patient_declared')
      `);
    });

    const allergies = await listAllergiesForPrescribing(ctx(practiceA, memberA), patientId);
    expect(allergies.map((a) => a.allergenText)).not.toContain("Vitamina D3 2000UI");

    const supplements = await runWithPracticeContext(ctx(practiceA, memberA), async (tx) =>
      (await tx.execute(sql`
        SELECT free_text FROM tier2.patient_supplement WHERE patient_id = ${patientId}
      `)) as unknown as { free_text: string }[],
    );
    expect(supplements.map((s) => s.free_text)).toContain("Vitamina D3 2000UI");
  });
});

describe("intake → cumulative record projection (0060 + W2 allergy field)", () => {
  const practiceC = randomUUID();
  const memberC = randomUUID();
  const patientC = randomUUID();

  it("turns a patient's catalogue declaration into a prescribing-visible row", async () => {
    await seedPractices([practiceC]);
    await runWithPracticeContext(ctx(practiceC, memberC), async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${patientC}, 'Pacient Intake', ${practiceC})
      `);
    });

    // Exactly what the intake form submits for an `allergy` safety-typed
    // field: catalogue CODES, plus one "other, specify" entry (§4.4).
    await projectIntakeDeclarations({
      practiceId: practiceC,
      patientId: patientC,
      schema: {
        title: "Formular",
        locale: "ro",
        fields: [
          {
            key: "alergii",
            label: "Alergii cunoscute",
            type: "multiselect",
            required: false,
            safetyType: "allergy",
          },
        ],
      },
      values: { alergii: ["alg.peniciline", "alg.arahide", "free:Kiwi"] },
    });

    const list = await listAllergiesForPrescribing(ctx(practiceC, memberC), patientC);

    // All three reach the prescriber, unconfirmed.
    expect(list).toHaveLength(3);
    expect(list.every((a) => !a.confirmed)).toBe(true);
    expect(list.every((a) => a.source === "patient_declared")).toBe(true);

    // Coded entries carry the CLINICAL label and their ATC binding — the
    // patient picked "Penicilină și antibiotice înrudite"; the physician reads
    // the clinical wording, and a prescribed CIM code can resolve to J01C.
    const penicillin = list.find((a) => a.allergenCode === "alg.peniciline")!;
    expect(penicillin.allergenText).toBe("Alergie la peniciline");
    expect(penicillin.atcCode).toBe("J01C");
    expect(penicillin.allergenType).toBe("medication");

    // The uncoded entry survives with its text, and is NOT given a code.
    const kiwi = list.find((a) => a.allergenText === "Kiwi")!;
    expect(kiwi.allergenCode).toBeNull();
  });

  it("logs the uncoded entry so recurrence can drive curation (§4.4)", async () => {
    const rows = (await db1.execute(sql`
      SELECT raw_text, occurrences, status FROM tier1.terminology_uncoded
      WHERE terminology_code = 'allergen' AND practice_id = ${practiceC}
    `)) as unknown as { raw_text: string; occurrences: number; status: string }[];

    const kiwi = rows.find((r) => r.raw_text === "Kiwi");
    expect(kiwi, "an uncoded entry must be logged, never silently dropped").toBeDefined();
    // Never auto-mapped to a "close enough" code.
    expect(kiwi!.status).toBe("unmapped");
  });

  it("re-declaring does not duplicate, and cannot undo a confirmation", async () => {
    const before = await listAllergiesForPrescribing(ctx(practiceC, memberC), patientC);
    const penicillin = before.find((a) => a.allergenCode === "alg.peniciline")!;
    await confirmAllergyForContext(ctx(practiceC, memberC), penicillin.id);

    // The patient fills a second intake at the next visit with the same answer.
    await projectIntakeDeclarations({
      practiceId: practiceC,
      patientId: patientC,
      schema: {
        title: "Formular",
        locale: "ro",
        fields: [
          {
            key: "alergii",
            label: "Alergii cunoscute",
            type: "multiselect",
            required: false,
            safetyType: "allergy",
          },
        ],
      },
      values: { alergii: ["alg.peniciline"] },
    });

    const after = await listAllergiesForPrescribing(ctx(practiceC, memberC), patientC);
    expect(after).toHaveLength(before.length);
    // The physician's confirmation survives a re-declaration.
    expect(after.find((a) => a.id === penicillin.id)!.confirmed).toBe(true);
  });
});
