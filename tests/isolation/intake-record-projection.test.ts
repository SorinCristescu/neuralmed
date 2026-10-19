import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import type { FormSchema } from "@/features/forms/schema";
import { parseFormSchema } from "@/features/forms/schema";
import { projectRecordTargets } from "@/features/intake/server/record-projection";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { runWithPracticeContext } from "@/lib/db/session";

// A patient-filled form's record-bound answers (record-targets.ts) land in the
// Fișa medicală as UNCONFIRMED declarations — history, medication,
// supplements — and identity/insurance as a PENDING proposal. A repeat visit
// with the same answers adds nothing.

const practiceId = randomUUID();
const memberId = randomUUID();
const patientId = randomUUID();

const ctx = (): PracticeContext => ({
  practiceId,
  memberId,
  isAdmin: false,
  clinicalRole: "physician",
});

const SCHEMA = {
  title: "Fișă preconsultație",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motiv", type: "text", required: true },
    {
      key: "app",
      label: "Antecedente personale",
      type: "multiselect",
      required: false,
      recordTarget: "history.personal_pathological",
    },
    {
      key: "chir",
      label: "Intervenții",
      type: "textarea",
      required: false,
      recordTarget: "history.surgical",
    },
    {
      key: "med",
      label: "Medicație",
      type: "textarea",
      required: false,
      recordTarget: "medication",
    },
    {
      key: "supl",
      label: "Suplimente",
      type: "textarea",
      required: false,
      recordTarget: "supplement",
    },
    {
      key: "medic_familie",
      label: "Medic de familie",
      type: "text",
      required: false,
      recordTarget: "identity.family_doctor",
    },
    {
      key: "casa",
      label: "Casa",
      type: "text",
      required: false,
      recordTarget: "insurance.house_code",
    },
  ],
} as const;

const VALUES = {
  motiv: "Control",
  app: ["cond.anemie", "free:Gastrită cronică"],
  chir: "Apendicectomie 2010\n\n  Colecistectomie 2018 ",
  med: "Metformin 1000 mg\nEnalapril 10 mg",
  supl: "Magneziu",
  medic_familie: "Dr. Popescu",
  casa: "CASMB",
};

let schema: FormSchema;

async function rows() {
  return runWithPracticeContext(ctx(), async (tx) => {
    const history = (await tx.execute(sql`
      select category, item_code, description, source, confirmed_at
      from tier2.patient_history_item where patient_id = ${patientId}
      order by category, description
    `)) as unknown as {
      category: string;
      item_code: string | null;
      description: string;
      source: string;
      confirmed_at: string | null;
    }[];
    const medication = (await tx.execute(sql`
      select free_text, source, confirmed_at from tier2.patient_medication
      where patient_id = ${patientId} order by free_text
    `)) as unknown as { free_text: string; source: string; confirmed_at: string | null }[];
    const supplements = (await tx.execute(sql`
      select free_text from tier2.patient_supplement where patient_id = ${patientId}
    `)) as unknown as { free_text: string }[];
    const proposals = (await tx.execute(sql`
      select target, payload, status from tier2.patient_proposed_update
      where patient_id = ${patientId}
    `)) as unknown as { target: string; payload: Record<string, unknown>; status: string }[];
    return { history, medication, supplements, proposals };
  });
}

describe("intake → Fișa medicală projection (record targets)", () => {
  beforeAll(async () => {
    await db1.execute(sql`
      INSERT INTO tier1.practices (id, clerk_org_id, name, specialty)
      VALUES (${practiceId}, ${"org_rec_" + practiceId.slice(0, 8)}, 'Cabinet Fișă', 'cardiologie')
    `);
    await runWithPracticeContext(ctx(), async (tx) => {
      await tx.execute(sql`
        INSERT INTO tier2.patients (id, full_name, created_by_practice_id)
        VALUES (${patientId}, 'Pacient Fișă', ${practiceId})
      `);
    });
    const parsed = parseFormSchema(SCHEMA);
    expect(parsed.success).toBe(true);
    if (parsed.success) schema = parsed.data;
  });

  it("rejects a record target on a field type it cannot fill", () => {
    const bad = parseFormSchema({
      ...SCHEMA,
      fields: [{ key: "x", label: "X", type: "text", required: false, recordTarget: "medication" }],
    });
    expect(bad.success).toBe(false);
  });

  it("lands every answer UNCONFIRMED, and identity/insurance as a pending proposal", async () => {
    const result = await projectRecordTargets({ practiceId, patientId, schema, values: VALUES });
    expect(result).toEqual({ history: 4, medication: 2, supplements: 1, proposal: true });

    const r = await rows();
    expect(r.history.map((h) => [h.category, h.item_code, h.description])).toEqual([
      ["personal_pathological", "cond.anemie", "Anemie"],
      ["personal_pathological", null, "Gastrită cronică"],
      ["surgical", null, "Apendicectomie 2010"],
      ["surgical", null, "Colecistectomie 2018"],
    ]);
    expect(r.history.every((h) => h.source === "patient_declared" && !h.confirmed_at)).toBe(true);
    expect(r.medication.map((m) => m.free_text)).toEqual(["Enalapril 10 mg", "Metformin 1000 mg"]);
    expect(r.medication.every((m) => m.source === "patient_declared" && !m.confirmed_at)).toBe(true);
    expect(r.supplements.map((s) => s.free_text)).toEqual(["Magneziu"]);
    expect(r.proposals).toHaveLength(1);
    expect(r.proposals[0]).toMatchObject({
      target: "demographics",
      status: "pending",
      payload: { source: "intake", familyDoctor: "Dr. Popescu", insurance: { houseCode: "CASMB" } },
    });
  });

  it("a repeat visit with the same answers adds nothing", async () => {
    const again = await projectRecordTargets({
      practiceId,
      patientId,
      schema,
      values: { ...VALUES, med: "metformin 1000 MG" },
    });
    expect(again).toEqual({ history: 0, medication: 0, supplements: 0, proposal: false });
  });

  it("drops an unknown code instead of inventing a condition", async () => {
    const r = await projectRecordTargets({
      practiceId,
      patientId,
      schema,
      values: { motiv: "x", app: ["cond.nu_exista"] },
    });
    expect(r.history).toBe(0);
  });
});
