import { describe, expect, it } from "vitest";

import { computeWakeState } from "@/features/assistant/wake/coordinator";
import { keywordModelPath } from "@/features/assistant/wake/porcupine";

// TASK-106: the suspend rules, pure. The Scribe ALWAYS wins the microphone;
// continuous mode never arms off-desktop.

describe("computeWakeState", () => {
  it("listens only when enabled + desktop + no active Scribe capture", () => {
    expect(
      computeWakeState({ enabled: true, desktop: true, scribeActive: false }),
    ).toBe("listening");
  });

  it("auto-suspends whenever a Scribe capture is active", () => {
    expect(
      computeWakeState({ enabled: true, desktop: true, scribeActive: true }),
    ).toBe("suspended_scribe");
  });

  it("never arms off-desktop or when not enabled", () => {
    expect(
      computeWakeState({ enabled: true, desktop: false, scribeActive: false }),
    ).toBe("off");
    expect(
      computeWakeState({ enabled: false, desktop: true, scribeActive: false }),
    ).toBe("off");
    // Scribe + mobile + disabled — still just off.
    expect(
      computeWakeState({ enabled: false, desktop: false, scribeActive: true }),
    ).toBe("off");
  });
});

describe("keywordModelPath", () => {
  it("slugs the assistant name (diacritics stripped) into /wake/<slug>.ppn", () => {
    expect(keywordModelPath("Ava")).toBe("/wake/ava.ppn");
    expect(keywordModelPath("Ștefania Mia")).toBe("/wake/stefania-mia.ppn");
  });
});
