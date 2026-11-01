import { describe, expect, it } from "vitest";

import { adminLastDay, adminText, adminUntilFromDay, clinicalRoleText } from "@/features/members/labels";

describe("member labels (#178)", () => {
  it("names the clinical role, with the physician's specialty", () => {
    expect(clinicalRoleText("physician", "cardiologie")).toBe("Medic · Cardiologie");
    expect(clinicalRoleText("assistant", null)).toBe("Asistent");
    expect(clinicalRoleText("receptionist", null)).toBe("Recepționer");
    expect(clinicalRoleText("none", null)).toBe("—");
  });

  it("a grant until a day lasts through that day in Romania", () => {
    const until = adminUntilFromDay("2026-11-12");
    // Bucharest is UTC+2 in November: the 13th starts at 22:00 UTC on the 12th.
    expect(until.toISOString()).toBe("2026-11-12T22:00:00.000Z");
    expect(adminLastDay(until)).toBe("2026-11-12");
  });

  it("shows the admin grant", () => {
    expect(adminText(true, null)).toBe("Da");
    expect(adminText(true, "2026-11-12T22:00:00.000Z")).toBe("Până la 12.11.2026");
    expect(adminText(false, null)).toBe("—");
  });
});
