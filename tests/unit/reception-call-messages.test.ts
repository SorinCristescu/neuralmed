import { describe, expect, it } from "vitest";

import {
  COMPLAINT_LINE,
  LATE_DEFAULT_MINUTES,
  lateLine,
  lateToleranceMinutes,
  MESSAGE_LINE,
  minutesRo,
} from "@/features/reception/callMessages";
import { VOICE_SYSTEM_ADDENDUM } from "@/lib/ai/prompts/reception-voice";

describe("late arrivals", () => {
  it("only announces a delay within the cabinet's limit", () => {
    const r = lateLine(10, 15);
    expect(r.overTolerance).toBe(false);
    expect(r.say).toBe("Am anunțat cabinetul că întârziați 10 minute. Vă mai pot ajuta cu ceva?");
  });

  it("beyond the limit, promises a call back and no visit", () => {
    const r = lateLine(30, 15);
    expect(r.overTolerance).toBe(true);
    expect(r.say).toMatch(/30 de minute/);
    expect(r.say).toMatch(/un coleg vă va suna/);
    expect(r.say).not.toMatch(/vă primește/);
  });

  it("reads the cabinet setting, defaulting to 15 minutes", () => {
    expect(lateToleranceMinutes({ lateToleranceMinutes: 20 })).toBe(20);
    expect(lateToleranceMinutes({})).toBe(LATE_DEFAULT_MINUTES);
    expect(lateToleranceMinutes(null)).toBe(LATE_DEFAULT_MINUTES);
  });

  it("says minutes the Romanian way", () => {
    expect(minutesRo(1)).toBe("un minut");
    expect(minutesRo(5)).toBe("5 minute");
    expect(minutesRo(20)).toBe("20 de minute");
  });
});

describe("complaints and messages", () => {
  it("promise a contact, nothing more", () => {
    expect(COMPLAINT_LINE).toMatch(/persoană responsabilă vă va contacta/);
    expect(MESSAGE_LINE).toMatch(/veți fi sunat înapoi/);
  });

  it("the voice rules route each kind and forbid medical information", () => {
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/kind\s+„intarziere”/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/kind „reclamatie”/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/NICIO informație medicală/);
  });
});
