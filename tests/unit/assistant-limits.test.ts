import { describe, expect, it } from "vitest";

import { paceRefusal } from "@/features/assistant/server/limits";

// Ticket #103: the assistant's per-Membru pace, in clear Romanian.

const limits = { perMinute: 12, perDay: 300 };

describe("paceRefusal", () => {
  it("lets a question through under both limits", () => {
    expect(paceRefusal({ lastMinute: 11, lastDay: 299 }, limits)).toBeNull();
  });

  it("asks to wait after too many questions in a minute", () => {
    expect(paceRefusal({ lastMinute: 12, lastDay: 40 }, limits)).toBe(
      "Ați pus 12 întrebări în ultimul minut. Așteptați puțin și reîncercați.",
    );
  });

  it("says when the daily limit is reached", () => {
    expect(paceRefusal({ lastMinute: 0, lastDay: 300 }, limits)).toBe(
      "Ați ajuns la limita de 300 de întrebări în 24 de ore. Asistentul vă răspunde din nou mâine.",
    );
  });
});
