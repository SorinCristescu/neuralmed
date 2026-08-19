import { describe, expect, it } from "vitest";

import { buildExtractionTool } from "@/lib/ai/extraction/promptBuilder";
import { validateForPublish } from "@/features/forms/schema";
import { IMPLEMENTED_SAFETY_TYPES } from "@/features/forms/safety-types";
import { STARTERS } from "@/features/forms/starters";
import {
  PRIORITY_SPECIALTIES,
  SPECIALTY_STARTERS,
  specialtyStarterKey,
} from "@/features/forms/starters/specialties";
import {
  composeClinicalNote,
  EXAMINATION_SECTION_KEY,
} from "@/features/forms/starters/spine";
import { SPECIALTY_SEED } from "../../db/seeds/specialty-ro";

// W6 acceptance (spec Phase E, :1145): "a practice can adopt, edit and version
// a specialty template; the Scribe extraction prompt is generated from the
// active schema."
//
// The half of that gate concerning ADOPTION is exercised against the live DB
// by the forms isolation suites (createFromStarter → template + version row).
// What this file pins is what those cannot see: that the ten templates are
// STRUCTURALLY the same spine, that they bind to specialties that actually
// exist, and that the extraction contract regenerates from each one.

const SPECIALTY_CODES = new Set(SPECIALTY_SEED.map((s) => s.code));

describe("W6 — the generic clinical spine", () => {
  it("every §8.3 specialty template is the SAME spine", () => {
    // The claim in §8.3 is that a specialty "adds and replaces the examination
    // block" — everything else is shared. If that is true, then stripping each
    // template's examination block must leave ten identical field lists.
    const skeletons = PRIORITY_SPECIALTIES.map((code) => {
      const fields = SPECIALTY_STARTERS[specialtyStarterKey(code)].schema.fields;
      const examIndex = fields.findIndex((f) => f.key === EXAMINATION_SECTION_KEY);
      const investigationsIndex = fields.findIndex((f) => f.key === "investigatii");
      return [
        ...fields.slice(0, examIndex + 1),
        ...fields.slice(investigationsIndex),
      ].map((f) => f.key);
    });
    for (const skeleton of skeletons) {
      expect(skeleton).toEqual(skeletons[0]);
    }
    // And the spine is the one §8.3 names, in its order.
    expect(skeletons[0]).toEqual([
      "anamneza",
      "motivul_prezentarii",
      "istoricul_bolii_actuale",
      "istoric_relevant_nou",
      "examen_clinic",
      "investigatii",
      "investigatii_efectuate",
      "investigatii_recomandate",
      "concluzii",
      "diagnostic",
      "plan_terapeutic",
      "tratament",
      "urmarire",
    ]);
  });

  it("a specialty cannot reorder or drop the spine", () => {
    // composeClinicalNote takes ONLY the examination block, so there is no
    // parameter through which a specialty could move the diagnosis before the
    // examination or omit the treatment plan. This asserts the shape of the
    // seam, which is what makes the property above true by construction.
    const composed = composeClinicalNote({
      specialty: "cardiologie",
      name: "Test",
      examination: [{ key: "x", label: "X", type: "text", required: false }],
    });
    const keys = composed.schema.fields.map((f) => f.key);
    expect(keys.indexOf("motivul_prezentarii")).toBeLessThan(
      keys.indexOf(EXAMINATION_SECTION_KEY),
    );
    expect(keys.indexOf("x")).toBeGreaterThan(keys.indexOf(EXAMINATION_SECTION_KEY));
    expect(keys.indexOf("x")).toBeLessThan(keys.indexOf("diagnostic"));
    expect(keys.at(-1)).toBe("urmarire");
  });

  it("every spine carries the two enforced safety types", () => {
    // The diagnosis is catalogue-only and the treatment is per-line confirmed.
    // A specialty template that lost either would silently drop a field out of
    // the guarded path — the diagnosis would become free text.
    for (const key of Object.keys(SPECIALTY_STARTERS)) {
      const safety = SPECIALTY_STARTERS[key].schema.fields
        .map((f) => f.safetyType)
        .filter(Boolean);
      expect(safety, key).toContain("icd10");
      expect(safety, key).toContain("medication");
    }
  });
});

describe("W6 — the ten priority specialties", () => {
  it("covers exactly the ten §8.3 names", () => {
    expect(PRIORITY_SPECIALTIES).toHaveLength(10);
    expect([...PRIORITY_SPECIALTIES].sort()).toEqual([
      "cardiologie",
      "dermatovenerologie",
      "diabet",
      "endocrinologie",
      "medicina_familie",
      "medicina_interna",
      "neurologie",
      "obstetrica_ginecologie",
      "pediatrie",
      "psihiatrie",
    ]);
  });

  it("every specialty binds to a code that exists in the W1 catalogue", () => {
    // The binding is a plain string, so a typo would produce a template that
    // groups under nothing and silently never surfaces for its own physicians.
    for (const key of Object.keys(STARTERS)) {
      const s = STARTERS[key].specialty;
      if (!s) continue;
      expect(SPECIALTY_CODES.has(s), `${key} → specialty "${s}"`).toBe(true);
    }
  });

  it("the generic template belongs to NO specialty — it is the fallback", () => {
    // §8.3 :934 — every specialty outside the ten starts here.
    expect(SPECIALTY_STARTERS.generic_clinical_note.specialty).toBeUndefined();
  });

  it("every specialty template passes full publish validation", () => {
    for (const [key, starter] of Object.entries(SPECIALTY_STARTERS)) {
      const result = validateForPublish(starter.schema);
      expect(result.ok, `${key} must be publishable`).toBe(true);
    }
  });

  it("no specialty template ships a safety type the runtime does not implement", () => {
    // The W0-1 regression guard, applied to eleven new templates at once. A
    // starter ships to every practice that adopts it, so this is the widest
    // possible way to make a promise the runtime does not keep.
    const implemented = new Set(IMPLEMENTED_SAFETY_TYPES);
    for (const [key, starter] of Object.entries(SPECIALTY_STARTERS)) {
      for (const field of starter.schema.fields) {
        if (!field.safetyType) continue;
        expect(
          implemented.has(field.safetyType),
          `${key}.${field.key} is tagged "${field.safetyType}"`,
        ).toBe(true);
      }
    }
  });

  it("🔴 psychiatry's risk assessment is escalation-typed, and the type is real", () => {
    // §8.3 asks for it to be "escalation-typed". W6 shipped it UNTAGGED on
    // purpose — the routing did not exist, and tagging it would have re-made
    // the promise W0 removed (audit W0-1/I-8). W7 built the routing, so the
    // tag is now backed by code.
    //
    // The pairing is the assertion that matters: the tag is only legitimate
    // while `red_flag` has a registry policy. If someone removes the
    // escalation, IMPLEMENTED_SAFETY_TYPES loses red_flag and this fails —
    // which is exactly the coupling the original defect lacked.
    const risk = SPECIALTY_STARTERS.psihiatrie_clinical_note.schema.fields.find(
      (f) => f.key === "evaluare_risc",
    );
    expect(risk).toBeDefined();
    expect(risk?.safetyType).toBe("red_flag");
    expect(IMPLEMENTED_SAFETY_TYPES).toContain("red_flag");
    // The physician's own response is still recorded. An escalation tells
    // someone to look; it does not record what they decided.
    const conduct = SPECIALTY_STARTERS.psihiatrie_clinical_note.schema.fields.find(
      (f) => f.key === "conduita_risc",
    );
    expect(conduct).toBeDefined();
  });

  it("no template computes a clinical score — it only records one", () => {
    // §8.3's closing note: recording a score a physician determined is data
    // capture; computing and interpreting one crosses into decision support.
    // Every scored field is a select the physician picks from, and the AI is
    // told not to derive. This checks the instruction is actually there.
    const derived = [
      SPECIALTY_STARTERS.pediatrie_clinical_note.schema.fields.find(
        (f) => f.key === "percentile_crestere",
      ),
      SPECIALTY_STARTERS.neurologie_clinical_note.schema.fields.find(
        (f) => f.key === "screening_cognitiv",
      ),
      SPECIALTY_STARTERS.obstetrica_ginecologie_clinical_note.schema.fields.find(
        (f) => f.key === "varsta_gestationala",
      ),
    ];
    for (const field of derived) {
      expect(field?.aiInstructions ?? "").toMatch(/Nu calcul|nu calcul/);
    }
  });
});

describe("W6 — the extraction contract regenerates from the active schema", () => {
  it("every specialty template produces a valid extraction tool", () => {
    // The second half of the Phase E gate (:1145). The tool is rebuilt per call
    // from the visit's PINNED schema (promptBuilder.ts), so a new specialty
    // template needs no extraction code at all — this asserts that holds for
    // all eleven rather than assuming it.
    for (const [key, starter] of Object.entries(SPECIALTY_STARTERS)) {
      const tool = buildExtractionTool(starter.schema);
      const props = tool.input_schema.properties as {
        fields: { properties: Record<string, unknown>; required: string[] };
      };
      const valueBearing = starter.schema.fields.filter((f) => f.type !== "section");
      expect(Object.keys(props.fields.properties).sort(), key).toEqual(
        valueBearing.map((f) => f.key).sort(),
      );
      // Sections carry no value and must never become extraction targets.
      expect(props.fields.properties).not.toHaveProperty(EXAMINATION_SECTION_KEY);
    }
  });

  it("a specialty's own fields reach the extraction contract", () => {
    const tool = buildExtractionTool(
      SPECIALTY_STARTERS.neurologie_clinical_note.schema,
    );
    const props = tool.input_schema.properties as {
      fields: { properties: Record<string, unknown> };
    };
    expect(props.fields.properties).toHaveProperty("nervi_cranieni");
    expect(props.fields.properties).toHaveProperty("jurnal_crize");
  });
});
