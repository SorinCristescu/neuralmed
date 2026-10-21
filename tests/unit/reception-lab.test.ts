import { describe, expect, it } from "vitest";

import { KNOWN_LAB_PHONE, isLabCall, isLabPhone, knownPatientSlots, newLabCall } from "@/features/reception-lab/lab";
import { formatAppTime } from "@/lib/datetime";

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

describe("known lab patient", () => {
  it("uses a lab-range phone the lab accepts back", () => {
    expect(isLabCall({ callSid: newLabCall().callSid, phone: KNOWN_LAB_PHONE })).toBe(true);
  });

  it("proposes weekday slots at 11, 12 and 14 Bucharest time, starting tomorrow", () => {
    // Friday 2026-10-23 18:00 Bucharest → Monday and later, never the weekend.
    const slots = knownPatientSlots(new Date("2026-10-23T15:00:00Z"));
    const labels = slots.slice(0, 3).map((d) => formatAppTime(d, "EEEE HH:mm"));
    expect(labels).toEqual(["luni 11:00", "luni 12:00", "luni 14:00"]);
    expect(slots.every((d) => !["sâmbătă", "duminică"].includes(formatAppTime(d, "EEEE")))).toBe(true);
  });
});

describe("same number as the previous lab call", () => {
  it("accepts only lab-range numbers", () => {
    expect(isLabPhone(newLabCall().phone)).toBe(true);
    expect(isLabPhone("+40721111222")).toBe(false);
    expect(isLabPhone(undefined)).toBe(false);
  });
});
