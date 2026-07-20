import { describe, expect, it } from "vitest";

import { assertRedactionGate, RedactionGateError } from "@/lib/ai/client";
import type { AiSource } from "@/lib/ai/types";

// TASK-101: the redaction gate is a WHITELIST. The authorized-physician
// provenance passes; raw tier2 still throws; anything unknown throws (a new
// source cannot silently slip through without being added to the list).

describe("assertRedactionGate (TASK-101 whitelist)", () => {
  it("accepts the sanctioned provenances", () => {
    for (const source of [
      "tier1",
      "tier2_redacted",
      "patient_direct",
      "authorizedPhysicianContext",
    ] as AiSource[]) {
      expect(() => assertRedactionGate(source)).not.toThrow();
    }
  });

  it("tier2_raw still throws — the TASK-022 hook is intact", () => {
    expect(() => assertRedactionGate("tier2_raw")).toThrow(RedactionGateError);
  });

  it("an unreviewed source value throws (fail closed)", () => {
    expect(() =>
      assertRedactionGate("something_new" as AiSource),
    ).toThrow(RedactionGateError);
  });
});
