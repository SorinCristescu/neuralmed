import { describe, expect, it } from "vitest";

import { practiceShellKeys } from "@/lib/practice-shell-keys";

// The page column and the assistant launcher are siblings in the (practice)
// layout. With equal keys React kept the old column next to the new one after
// a demo persona switch (the Configurator stayed on the left of every page).

describe("practiceShellKeys", () => {
  const ctx = { practiceId: "p1", memberId: "m1" };

  it("never gives the column and the launcher the same key", () => {
    const keys = practiceShellKeys(ctx);
    expect(keys.column).not.toBe(keys.assistant);
  });

  it("changes both keys when the cabinet or the member changes", () => {
    const a = practiceShellKeys(ctx);
    const otherMember = practiceShellKeys({ ...ctx, memberId: "m2" });
    const otherCabinet = practiceShellKeys({ ...ctx, practiceId: "p2" });
    expect(otherMember.column).not.toBe(a.column);
    expect(otherMember.assistant).not.toBe(a.assistant);
    expect(otherCabinet.column).not.toBe(a.column);
    expect(otherCabinet.assistant).not.toBe(a.assistant);
  });
});
