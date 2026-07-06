import { describe, expect, it } from "vitest";

import type { FormSchema } from "@/features/forms/schema";
import { buildDefaultValues, buildFormValuesSchema } from "@/features/forms/values";

const schema: FormSchema = {
  title: "Test",
  locale: "ro",
  fields: [
    { key: "sectiune", label: "Secțiune", type: "section", required: false },
    { key: "nume", label: "Nume", type: "text", required: true },
    { key: "detalii", label: "Detalii", type: "textarea", required: false },
    { key: "tensiune", label: "TA", type: "number", required: true, unit: "mmHg" },
    { key: "puls", label: "Puls", type: "number", required: false, unit: "bpm" },
    {
      key: "ritm",
      label: "Ritm",
      type: "select",
      required: true,
      options: [{ value: "sinusal", label: "Sinusal" }],
    },
    {
      key: "durere",
      label: "Durere",
      type: "scale",
      required: false,
      options: [
        { value: "1", label: "1" },
        { value: "2", label: "2" },
      ],
    },
    {
      key: "semne",
      label: "Semne",
      type: "multiselect",
      required: true,
      options: [
        { value: "dispnee", label: "Dispnee" },
        { value: "edeme", label: "Edeme" },
      ],
    },
    { key: "acord", label: "Acord", type: "checkbox", required: true },
    { key: "optional_bifat", label: "Opțional", type: "checkbox", required: false },
    { key: "data_control", label: "Control", type: "date", required: false },
  ],
};

const valid = {
  nume: "Ion Popescu",
  detalii: "",
  tensiune: "120",
  puls: "",
  ritm: "sinusal",
  durere: "",
  semne: ["dispnee"],
  acord: true,
  optional_bifat: false,
  data_control: "",
};

describe("buildFormValuesSchema", () => {
  const values = buildFormValuesSchema(schema);

  it("accepts a fully valid submission", () => {
    expect(values.safeParse(valid).success).toBe(true);
  });

  it("skips section fields entirely", () => {
    expect("sectiune" in values.shape).toBe(false);
    expect("sectiune" in buildDefaultValues(schema)).toBe(false);
  });

  it("requires non-empty text, rejects blank required fields", () => {
    expect(values.safeParse({ ...valid, nume: "  " }).success).toBe(false);
  });

  it("validates numbers as decimals incl. RO comma, empty ok when optional", () => {
    expect(values.safeParse({ ...valid, tensiune: "36,6" }).success).toBe(true);
    expect(values.safeParse({ ...valid, tensiune: "abc" }).success).toBe(false);
    expect(values.safeParse({ ...valid, tensiune: "" }).success).toBe(false); // required
    expect(values.safeParse({ ...valid, puls: "72" }).success).toBe(true);
  });

  it("locks select/scale/multiselect to their option values", () => {
    expect(values.safeParse({ ...valid, ritm: "galop" }).success).toBe(false);
    expect(values.safeParse({ ...valid, durere: "2" }).success).toBe(true);
    expect(values.safeParse({ ...valid, durere: "9" }).success).toBe(false);
    expect(values.safeParse({ ...valid, semne: ["gripa"] }).success).toBe(false);
  });

  it("requires at least one multiselect choice and a checked required checkbox", () => {
    expect(values.safeParse({ ...valid, semne: [] }).success).toBe(false);
    expect(values.safeParse({ ...valid, acord: false }).success).toBe(false);
  });

  it("builds controlled defaults for every value-bearing field", () => {
    expect(buildDefaultValues(schema)).toEqual({
      nume: "",
      detalii: "",
      tensiune: "",
      puls: "",
      ritm: "",
      durere: "",
      semne: [],
      acord: false,
      optional_bifat: false,
      data_control: "",
    });
  });
});
