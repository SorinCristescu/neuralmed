import { describe, expect, it } from "vitest";

import { canManageKind, FORM_KINDS } from "@/features/forms/guard";
import { draftShapeSchema, validateForPublish } from "@/features/forms/schema";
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

describe("role guard", () => {
  it("physicians manage every kind", () => {
    for (const kind of FORM_KINDS) {
      expect(canManageKind("physician", kind)).toBe(true);
    }
  });

  it("admins manage only non-clinical kinds", () => {
    expect(canManageKind("admin", "consent")).toBe(true);
    expect(canManageKind("admin", "admin_doc")).toBe(true);
    expect(canManageKind("admin", "clinical_note")).toBe(false);
    expect(canManageKind("admin", "previsit_intake")).toBe(false);
    expect(canManageKind("admin", "followup")).toBe(false);
  });

  it("assistants manage none", () => {
    for (const kind of FORM_KINDS) {
      expect(canManageKind("assistant", kind)).toBe(false);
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
});
