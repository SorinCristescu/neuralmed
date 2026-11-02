import { describe, expect, it } from "vitest";

import {
  parseTelemedicineTexts,
  setupProgress,
  setupSteps,
  visibleInPortal,
  type SetupInput,
} from "@/features/telemedicine/setup";

// Organizație › Telemedicină (#251): the list of steps (Q-A2), what each one
// needs to count as done, and when patients start seeing «Video».

const ready = { eligible: true, picked: true, testPassed: true, hasVideoHours: true };

const complete: SetupInput = {
  enabled: true,
  doctors: [ready],
  videoTypeCount: 1,
  textsConfirmed: true,
};

const status = (input: SetupInput) => Object.fromEntries(setupSteps(input).map((s) => [s.key, s.status]));

describe("setupSteps", () => {
  it("lists the eight steps in order", () => {
    expect(setupSteps(complete).map((s) => s.key)).toEqual([
      "pornire",
      "specialitati",
      "medici",
      "tipuri",
      "program",
      "texte",
      "apel_test",
      "plata",
    ]);
  });

  it("marks everything done for a cabinet that finished", () => {
    expect(status(complete)).toEqual({
      pornire: "done",
      specialitati: "done",
      medici: "done",
      tipuri: "done",
      program: "done",
      texte: "done",
      apel_test: "done",
      plata: "later",
    });
  });

  it("a cabinet that has not turned it on has every step still to do", () => {
    const s = status({ enabled: false, doctors: [], videoTypeCount: 0, textsConfirmed: false });
    expect(s.pornire).toBe("todo");
    expect(s.specialitati).toBe("todo");
    expect(s.medici).toBe("todo");
  });

  it("only eligible doctors count", () => {
    const s = status({ ...complete, doctors: [{ ...ready, eligible: false }] });
    expect(s.specialitati).toBe("todo");
    expect(s.medici).toBe("todo");
    expect(s.program).toBe("todo");
    expect(s.apel_test).toBe("todo");
  });

  it("the video hours must belong to a doctor who was picked", () => {
    const s = status({
      ...complete,
      doctors: [
        { ...ready, picked: false, hasVideoHours: true },
        { ...ready, hasVideoHours: false },
      ],
    });
    expect(s.medici).toBe("done");
    expect(s.program).toBe("todo");
  });

  it("the test call is done once a picked doctor passed it (Q-A7)", () => {
    expect(status(complete).apel_test).toBe("done");
    const untested = { ...complete, doctors: complete.doctors.map((d) => ({ ...d, testPassed: false })) };
    expect(status(untested).apel_test).toBe("todo");
  });
});

describe("setupProgress", () => {
  it("counts the seven steps of Faza A; the payment step is not counted", () => {
    expect(setupProgress(setupSteps(complete))).toEqual({ done: 7, total: 7 });
    const half = setupSteps({ ...complete, textsConfirmed: false, videoTypeCount: 0 });
    expect(setupProgress(half)).toEqual({ done: 5, total: 7 });
  });
});

describe("visibleInPortal", () => {
  it("is true once one doctor is fully ready and the cabinet has finished its part", () => {
    expect(visibleInPortal(complete)).toBe(true);
  });

  it("needs one doctor who is eligible, picked, tested and has video hours", () => {
    expect(visibleInPortal({ ...complete, doctors: [{ ...ready, testPassed: false }] })).toBe(false);
    expect(visibleInPortal({ ...complete, doctors: [{ ...ready, hasVideoHours: false }] })).toBe(false);
    expect(
      visibleInPortal({
        ...complete,
        doctors: [
          { ...ready, testPassed: false },
          { ...ready, hasVideoHours: false },
        ],
      }),
    ).toBe(false);
  });

  it("needs the cabinet switched on, a video type and the confirmed texts", () => {
    expect(visibleInPortal({ ...complete, enabled: false })).toBe(false);
    expect(visibleInPortal({ ...complete, videoTypeCount: 0 })).toBe(false);
    expect(visibleInPortal({ ...complete, textsConfirmed: false })).toBe(false);
  });
});

describe("parseTelemedicineTexts", () => {
  it("reads the cabinet's texts from practices.settings", () => {
    expect(
      parseTelemedicineTexts({
        telemedicine: { contact: "0722 000 000", support: "office@neuralmed.io", confirmedAt: "2026-11-02T10:00:00.000Z" },
      }),
    ).toEqual({ contact: "0722 000 000", support: "office@neuralmed.io", confirmedAt: "2026-11-02T10:00:00.000Z" });
  });

  it("is empty when nothing was saved, or when the value is malformed", () => {
    const empty = { contact: "", support: "", confirmedAt: null };
    expect(parseTelemedicineTexts({})).toEqual(empty);
    expect(parseTelemedicineTexts(null)).toEqual(empty);
    expect(parseTelemedicineTexts({ telemedicine: "x" })).toEqual(empty);
    expect(parseTelemedicineTexts({ telemedicine: { contact: 5 } })).toEqual(empty);
  });
});
