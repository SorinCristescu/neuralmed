import { describe, expect, it } from "vitest";

import { canManageKind, FORM_KINDS } from "@/features/forms/guard";
import { draftShapeSchema, validateForPublish } from "@/features/forms/schema";
import { IMPLEMENTED_SAFETY_TYPES } from "@/features/forms/safety-types";
import { STARTERS } from "@/features/forms/starters";

const base = {
  title: "Notă",
  locale: "ro",
  fields: [
    { key: "camp_unu", label: "Câmp unu", type: "text", required: true },
  ],
};

describe("publish validation (TASK-016)", () => {
  it("passes a valid draft through, trimmed", () => {
    const result = validateForPublish({
      ...base,
      fields: [{ ...base.fields[0], label: "  Câmp unu  " }],
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.schema.fields[0].label).toBe("Câmp unu");
  });

  it("maps duplicate-key errors to the offending field path", () => {
    const result = validateForPublish({
      ...base,
      fields: [base.fields[0], { ...base.fields[0] }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.path === "fields.1.key")).toBe(true);
      expect(result.issues[0].message).toContain("se repetă");
    }
  });

  it("maps empty-label errors", () => {
    const result = validateForPublish({
      ...base,
      fields: [{ ...base.fields[0], label: "   " }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.path === "fields.0.label")).toBe(true);
    }
  });

  it("maps select-without-options errors", () => {
    const result = validateForPublish({
      ...base,
      fields: [{ ...base.fields[0], type: "select" }],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.path === "fields.0.options")).toBe(true);
    }
  });
});

describe("draft autosave shape (lenient)", () => {
  it("accepts a half-built form (empty labels, no fields)", () => {
    expect(draftShapeSchema.safeParse({ title: "", locale: "ro", fields: [] }).success).toBe(true);
    expect(
      draftShapeSchema.safeParse({
        title: "X",
        locale: "ro",
        fields: [{ key: "", label: "", type: "select" }], // invalid for publish, fine as draft
      }).success,
    ).toBe(true);
  });

  it("rejects non-form envelopes", () => {
    expect(draftShapeSchema.safeParse(null).success).toBe(false);
    expect(draftShapeSchema.safeParse({ title: "X", locale: "en", fields: [] }).success).toBe(false);
    expect(draftShapeSchema.safeParse({ title: "X", locale: "ro", fields: "nope" }).success).toBe(false);
  });
});

const physician = { isAdmin: false, clinicalRole: "physician" as const };
const admin = { isAdmin: true, clinicalRole: "none" as const };
const assistant = { isAdmin: false, clinicalRole: "assistant" as const };

describe("role guard", () => {
  it("physicians manage every kind", () => {
    for (const kind of FORM_KINDS) {
      expect(canManageKind(physician, kind)).toBe(true);
    }
  });

  it("admins manage only non-clinical kinds", () => {
    expect(canManageKind(admin, "consent")).toBe(true);
    expect(canManageKind(admin, "admin_doc")).toBe(true);
    expect(canManageKind(admin, "clinical_note")).toBe(false);
    expect(canManageKind(admin, "previsit_intake")).toBe(false);
    expect(canManageKind(admin, "followup")).toBe(false);
  });

  it("assistants manage none", () => {
    for (const kind of FORM_KINDS) {
      expect(canManageKind(assistant, kind)).toBe(false);
    }
  });
});

describe("starter registry", () => {
  it("every starter schema passes full publish validation", () => {
    for (const [key, starter] of Object.entries(STARTERS)) {
      const result = validateForPublish(starter.schema);
      expect(result.ok, `starter ${key} must be publishable`).toBe(true);
    }
  });

  it("ships the TASK-024 library, the W6 specialty set and the document forms", () => {
    // A frozen list, on purpose: it catches a starter silently disappearing,
    // which no other test would notice — a missing starter is an empty
    // dropdown entry, not an error.
    expect(Object.keys(STARTERS).sort()).toEqual([
      // TASK-024, the original library.
      "cardiology_clinical_note",
      "cardiology_followup",
      "consent_audio_recording",
      "consent_gdpr_contact",
      "consent_gdpr_health_data",
      "intake_generic",
      // W6 (spec §8.3): the ten priority specialties + the generic spine.
      "cardiologie_clinical_note",
      "dermatovenerologie_clinical_note",
      "diabet_clinical_note",
      "endocrinologie_clinical_note",
      "generic_clinical_note",
      "medicina_familie_clinical_note",
      "medicina_interna_clinical_note",
      "neurologie_clinical_note",
      "obstetrica_ginecologie_clinical_note",
      "pediatrie_clinical_note",
      "psihiatrie_clinical_note",
      // 0080: medical documents as forms.
      "doc_medical_letter",
    ].sort());
    expect(STARTERS.cardiology_clinical_note.kind).toBe("clinical_note");
    // The clinical note carries the enforced safety types.
    const safety = STARTERS.cardiology_clinical_note.schema.fields.map(
      (f) => f.safetyType,
    );
    expect(safety).toContain("icd10");
    expect(safety).toContain("medication");
  });

  // Audit W0-1 / W2. A starter ships to every practice that adopts it, so an
  // unimplemented safety type here is the widest possible way to make a
  // promise the runtime does not keep — cardiology_clinical_note carried
  // `red_flag` while no escalation path existed anywhere.
  it("no starter ships a safety type without a registry policy", () => {
    const implemented = new Set(IMPLEMENTED_SAFETY_TYPES);
    for (const [key, starter] of Object.entries(STARTERS)) {
      for (const field of starter.schema.fields) {
        if (!field.safetyType) continue;
        expect(
          implemented.has(field.safetyType),
          `${key}.${field.key} is tagged "${field.safetyType}" — no policy in safety-types.ts`,
        ).toBe(true);
      }
    }
  });

  it("every consent clause carries the vetted legal-core marker", () => {
    for (const key of [
      "consent_gdpr_contact",
      "consent_gdpr_health_data",
      "consent_audio_recording",
    ]) {
      const fields = STARTERS[key].schema.fields;
      const checkboxes = fields.filter((f) => f.type === "checkbox");
      expect(checkboxes.length, key).toBeGreaterThanOrEqual(3);
      expect(checkboxes.every((f) => f.legalCore === true), key).toBe(true);
    }
  });
});
