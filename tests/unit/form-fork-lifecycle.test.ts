import { describe, expect, it } from "vitest";

import { pickRolloutTarget, restoredStatus } from "@/features/forms/fork-lifecycle";

// «Activ în toate cabinetele» vs. a cabinet that archived its copy: the
// cabinet's archive wins, the rollout never brings the form back as a new
// copy (7.6). «Restaurează» puts an archived form back where it was.

describe("pickRolloutTarget", () => {
  it("creates a copy when the cabinet has none", () => {
    expect(pickRolloutTarget([])).toEqual({ kind: "create" });
  });

  it("leaves the cabinet alone when its only copies are archived", () => {
    expect(pickRolloutTarget([{ id: "a", status: "archived" }])).toEqual({ kind: "retired" });
    expect(
      pickRolloutTarget([
        { id: "a", status: "archived" },
        { id: "b", status: "archived" },
      ]),
    ).toEqual({ kind: "retired" });
  });

  it("targets the live copy when there is one, archived copies aside", () => {
    const live = { id: "b", status: "active" };
    expect(pickRolloutTarget([{ id: "a", status: "archived" }, live])).toEqual({ kind: "live", fork: live });
    const draft = { id: "c", status: "draft" };
    expect(pickRolloutTarget([draft])).toEqual({ kind: "live", fork: draft });
  });
});

describe("restoredStatus", () => {
  it("a form with a published version comes back active", () => {
    expect(restoredStatus(1)).toBe("active");
    expect(restoredStatus(4)).toBe("active");
  });

  it("a form never published comes back as a draft", () => {
    expect(restoredStatus(0)).toBe("draft");
  });
});
