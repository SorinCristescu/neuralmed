import { describe, expect, it } from "vitest";

import { selfServiceHours, tooCloseMessage } from "@/features/reception/selfService";

describe("self-service window", () => {
  it("defaults to 24 h and clamps to 0–168", () => {
    expect(selfServiceHours({})).toBe(24);
    expect(selfServiceHours(null)).toBe(24);
    expect(selfServiceHours({ minHoursBefore: 0 })).toBe(0);
    expect(selfServiceHours({ minHoursBefore: 500 })).toBe(168);
    expect(selfServiceHours({ minHoursBefore: -3 })).toBe(0);
    expect(selfServiceHours({ minHoursBefore: "12" })).toBe(24);
  });

  it("tells the model the EXISTING appointment is too close and to stop proposing dates", () => {
    const voice = tooCloseMessage(24, "phone_ai");
    expect(voice).toContain("24 de ore");
    expect(voice).toMatch(/noua dată propusă nu schimbă nimic/);
    expect(voice).toMatch(/NU mai propune alte date/);
    expect(voice).toContain("transfer_to_human");
    expect(voice).toContain("take_message");
    expect(voice).not.toContain("handoff");
  });

  it("on WhatsApp the person comes through handoff", () => {
    const wa = tooCloseMessage(2, "whatsapp");
    expect(wa).toContain("2 ore");
    expect(wa).toContain("handoff");
    expect(wa).toContain("recepție");
  });
});
