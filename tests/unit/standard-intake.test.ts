import { describe, expect, it } from "vitest";

import { parseFormSchema } from "@/features/forms/schema";
import { STARTERS } from "@/features/forms/starters";
import { buildDefaultValues, buildFormValuesSchema, stripHiddenValues } from "@/features/forms/values";

// The standard pre-consultation questionnaire (Pas 3b): it is a valid form,
// it binds to every part of the Fișa pacientului, and its insurance and
// allergy details are required only when they apply.

const starter = STARTERS.intake_generic;
const schema = starter.schema;
const field = (key: string) => schema.fields.find((f) => f.key === key)!;

const base = {
  // What the form holds before anything is typed: every field has a value.
  ...buildDefaultValues(schema),
  motivul_vizitei: "Control",
  sex: "F",
  cetatenie: "Română",
  act_tip: "CI",
  act_serie_numar: "CJ 123456",
  adresa_strada: "Str. Exemplu 1",
  adresa_localitate: "Cluj-Napoca",
  adresa_judet: "Cluj",
  are_alergii: "nu",
};

describe("the standard pre-consultation questionnaire", () => {
  it("is a publishable form", () => {
    const r = parseFormSchema(schema);
    expect(r.success, JSON.stringify(r.error?.issues)).toBe(true);
    expect(starter.name).toBe("Chestionar de pre-consultație");
  });

  it("feeds identity, insurance, history and supplements of the record", () => {
    const targets = new Set(schema.fields.map((f) => f.recordTarget).filter(Boolean));
    for (const t of [
      "identity.sex",
      "identity.citizenship",
      "identity.id_doc_type",
      "identity.id_doc_number",
      "identity.address_line",
      "identity.address_city",
      "identity.address_county",
      "insurance.insured",
      "insurance.category",
      "insurance.valid_to",
      "history.personal_pathological",
      "history.family",
      "history.surgical",
      "supplement",
    ]) {
      expect(targets.has(t as never), t).toBe(true);
    }
    expect(field("alergii").safetyType).toBe("allergy");
  });

  it("requires sex, citizenship, ID, address and the insured answer", () => {
    for (const k of ["sex", "cetatenie", "act_tip", "act_serie_numar", "adresa_strada", "adresa_localitate", "adresa_judet", "asigurat"]) {
      expect(field(k).required, k).toBe(true);
    }
    expect(field("categorie_asigurat").options?.length).toBe(80);
  });

  it("asks the insurance category and validity only of an insured patient", () => {
    const v = buildFormValuesSchema(schema);
    expect(v.safeParse({ ...base, asigurat: "nu" }).success).toBe(true);
    const insured = v.safeParse({ ...base, asigurat: "da" });
    expect(insured.success).toBe(false);
    expect(insured.error?.issues.map((i) => i.path[0]).sort()).toEqual(["asigurat_pana_la", "categorie_asigurat"]);
    expect(
      v.safeParse({ ...base, asigurat: "da", categorie_asigurat: "3", asigurat_pana_la: "2026-12-31" }).success,
    ).toBe(true);
  });

  it("asks which allergies only after «da», and drops a stale list after «nu»", () => {
    const v = buildFormValuesSchema(schema);
    expect(v.safeParse({ ...base, asigurat: "nu", are_alergii: "da", alergii: [] }).success).toBe(false);
    expect(stripHiddenValues(schema, { ...base, asigurat: "nu", alergii: ["free:polen"] })).not.toHaveProperty("alergii");
  });
});
