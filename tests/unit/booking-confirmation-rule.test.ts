import { describe, expect, it } from "vitest";

import { sendsBookingConfirmation } from "@/features/reception/commitOutcome";

// #53: «programarea … a fost confirmată» follows a new booking only — never a
// cancellation or a reschedule, never a failed commit.

describe("sendsBookingConfirmation", () => {
  it("a new booking is confirmed to the patient", () => {
    expect(sendsBookingConfirmation({ ok: true, kind: "booking", appointmentId: "a1", summary: "" })).toBe(true);
  });

  it("a cancellation or a reschedule is not", () => {
    expect(sendsBookingConfirmation({ ok: true, kind: "cancellation", appointmentId: "a1", summary: "" })).toBe(false);
    expect(sendsBookingConfirmation({ ok: true, kind: "reschedule", appointmentId: "a1", summary: "" })).toBe(false);
  });

  it("nor a commit that failed or left no appointment", () => {
    expect(sendsBookingConfirmation({ ok: false, error: "expirat" })).toBe(false);
    expect(sendsBookingConfirmation({ ok: true, kind: "booking", appointmentId: null, summary: "" })).toBe(false);
  });
});
