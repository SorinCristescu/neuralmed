import { describe, expect, it } from "vitest";

import { detectRedFlags, isMarkedAnswer } from "@/features/forms/red-flags";
import type { FormSchema } from "@/features/forms/schema";

// W7 / audit W0-1 + I-8. The detection rule behind `red_flag`.
//
// ⚠️ EVERY TEST HERE IS ABOUT THE SAME ASYMMETRY. A false escalation costs a
// physician ten seconds of reading; a missed one costs what the field was put
// there to catch. So the rule resolves every ambiguity towards flagging, and
// the tests that matter most are the ones asserting a WEIRD value escalates
// rather than being silently treated as safe.

describe("isMarkedAnswer — ambiguity resolves towards escalating", () => {
  it("only an explicitly empty answer is unmarked", () => {
    expect(isMarkedAnswer(null)).toBe(false);
    expect(isMarkedAnswer(undefined)).toBe(false);
    expect(isMarkedAnswer("")).toBe(false);
    expect(isMarkedAnswer("   ")).toBe(false);
    expect(isMarkedAnswer(false)).toBe(false);
    expect(isMarkedAnswer(0)).toBe(false);
    expect(isMarkedAnswer([])).toBe(false);
  });

  it("a checkbox ticked is marked", () => {
    expect(isMarkedAnswer(true)).toBe(true);
  });

  it("a scale reads zero as the unmarked end, anything above it as marked", () => {
    // Scale answers arrive as STRINGS from the form model (values.ts keeps
    // numbers as strings so units and precision survive round-trips), so both
    // shapes have to work or a scale field would escalate on every render.
    expect(isMarkedAnswer("0")).toBe(false);
    expect(isMarkedAnswer(0)).toBe(false);
    expect(isMarkedAnswer("1")).toBe(true);
    expect(isMarkedAnswer(7)).toBe(true);
    expect(isMarkedAnswer("7")).toBe(true);
  });

  it("a negative sentinel option is unmarked; any other selection is not", () => {
    expect(isMarkedAnswer("nu")).toBe(false);
    expect(isMarkedAnswer("Niciunul")).toBe(false);
    expect(isMarkedAnswer("fara_risc_identificat")).toBe(false);
    expect(isMarkedAnswer("da")).toBe(true);
    expect(isMarkedAnswer("ideatie_autolitica")).toBe(true);
  });

  it("a multiselect of ONLY negatives is unmarked; one real selection marks it", () => {
    expect(isMarkedAnswer(["nu"])).toBe(false);
    expect(isMarkedAnswer(["fara_risc_identificat"])).toBe(false);
    expect(isMarkedAnswer(["fara_risc_identificat", "plan_autolitic"])).toBe(true);
  });

  it("🔴 an uninterpretable value ESCALATES rather than being assumed safe", () => {
    // The failure mode this rule exists to prevent: a value shape the form
    // model does not produce today — a nested object from a future field type,
    // a Date, a number that arrived boxed — quietly reading as "no". Anything
    // that is an answer of some kind on a red-flag field is marked.
    expect(isMarkedAnswer({ unexpected: "shape" })).toBe(true);
    expect(isMarkedAnswer(new Date())).toBe(true);
    expect(isMarkedAnswer([{ nested: true }])).toBe(true);
    // Free text on a red-flag field: the patient wrote something.
    expect(isMarkedAnswer("mă simt foarte rău")).toBe(true);
  });
});

const SCHEMA: FormSchema = {
  title: "Chestionar",
  locale: "ro",
  fields: [
    { key: "sectiune", label: "Simptome", type: "section", required: false },
    { key: "motiv", label: "Motivul vizitei", type: "textarea", required: false },
    {
      key: "durere_toracica",
      label: "Durere în piept",
      type: "checkbox",
      required: false,
      safetyType: "red_flag",
    },
    {
      key: "simptome_grave",
      label: "Simptome de alarmă",
      type: "multiselect",
      required: false,
      safetyType: "red_flag",
      options: [
        { value: "niciunul", label: "Niciunul" },
        { value: "lesin", label: "Leșin" },
        { value: "dispnee", label: "Dispnee severă" },
      ],
    },
  ],
};

describe("detectRedFlags", () => {
  it("returns nothing when no red-flag field is marked", () => {
    expect(
      detectRedFlags(SCHEMA, {
        motiv: "control de rutină",
        durere_toracica: false,
        simptome_grave: ["niciunul"],
      }),
    ).toEqual([]);
  });

  it("ignores non-red-flag fields however alarming they read", () => {
    // `motiv` is free text with no safety type. The escalation must key off
    // the TYPE the author chose, never off the content — a module that started
    // reading answers for alarming words would be undeclared triage.
    expect(detectRedFlags(SCHEMA, { motiv: "durere toracică severă" })).toEqual([]);
  });

  it("carries the label and a readable answer, so the task needs no schema", () => {
    const hits = detectRedFlags(SCHEMA, {
      durere_toracica: true,
      simptome_grave: ["lesin", "dispnee"],
    });
    expect(hits).toHaveLength(2);
    expect(hits[0]).toEqual({
      fieldKey: "durere_toracica",
      label: "Durere în piept",
      answer: "Da",
    });
    // Option VALUES are resolved to their labels — a physician reading the
    // task should not have to decode `lesin`.
    expect(hits[1].answer).toBe("Leșin, Dispnee severă");
  });

  it("a missing answer is not a marked one", () => {
    // A patient who skipped an optional red-flag field has not reported
    // anything. Escalating on absence would make every partial form an alert.
    expect(detectRedFlags(SCHEMA, {})).toEqual([]);
  });
});
