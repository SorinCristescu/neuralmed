import { describe, expect, it } from "vitest";

import { isLabCall, newLabCall } from "@/features/reception-lab/lab";

describe("reception lab calls", () => {
  it("mints a fresh Twilio-shaped call in the unallocated +40 700 range", () => {
    const a = newLabCall();
    const b = newLabCall();
    expect(a.callSid).toMatch(/^CA[0-9a-f]{32}$/);
    expect(a.phone).toMatch(/^\+40700\d{6}$/);
    expect(a.callSid).not.toBe(b.callSid);
    expect(isLabCall(a)).toBe(true);
  });

  it("refuses a call that could point at a real number or a forged sid", () => {
    expect(isLabCall({ callSid: newLabCall().callSid, phone: "+40721111222" })).toBe(false);
    expect(isLabCall({ callSid: "CA123", phone: "+40700000001" })).toBe(false);
    expect(isLabCall({})).toBe(false);
  });
});
