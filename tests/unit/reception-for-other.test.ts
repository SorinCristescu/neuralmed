import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { dependentFor, forOtherProblem, confirmedReply } from "@/features/reception/server/agent";
import { bookingSummary } from "@/features/reception/server/staging";
import { buildReceptionSystemPrompt } from "@/lib/ai/prompts/reception";
import { VOICE_SYSTEM_ADDENDUM } from "@/lib/ai/prompts/reception-voice";

describe("forOtherProblem", () => {
  const now = new Date("2026-10-21T12:00:00Z");
  it("asks for a child's birth date", () => {
    expect(forOtherProblem({ relation: "copil" }, undefined, now)).toMatch(/data nașterii copilului/);
    expect(forOtherProblem({ relation: "copil", dateOfBirth: "2016-05-10" }, undefined, now)).toBeNull();
  });
  it("never moves a third party's record with the old-number check", () => {
    expect(forOtherProblem({ relation: "părinte" }, "0722000000", now)).toMatch(/take_message/);
  });
  it("refuses an impossible birth date", () => {
    expect(forOtherProblem({ relation: "copil", dateOfBirth: "2030-01-01" }, undefined, now)).toMatch(/nu este validă/);
  });
  it("lets an adult relative through without a birth date", () => {
    expect(forOtherProblem({ relation: "părinte" }, undefined, now)).toBeNull();
  });
});

describe("dependentFor", () => {
  const details = { stagedId: "s1", relation: "copil", dateOfBirth: "2016-05-10", callerName: "Elena Pop" };
  it("makes the calling parent the guardian of a minor", () => {
    expect(dependentFor(details, "s1", "+40722000000")).toEqual({
      dateOfBirth: "2016-05-10",
      guardian: { name: "Elena Pop", relation: "părinte", phone: "+40722000000" },
    });
  });
  it("gives no guardian for an adult relative", () => {
    expect(dependentFor({ stagedId: "s1", relation: "părinte" }, "s1", "+407")).toEqual({ guardian: null });
  });
  it("ignores details of another staged action", () => {
    expect(dependentFor(details, "other", "+407")).toBeUndefined();
    expect(dependentFor(null, "s1", "+407")).toBeUndefined();
  });
});

describe("read-back and confirmation for someone else", () => {
  it("says whose appointment it is", () => {
    const summary = bookingSummary({
      patientName: "Maria Pop",
      visitTypeName: "Consultație pediatrie",
      physicianName: "Dr. Ionescu",
      startsAt: "2026-10-26T12:00:00Z",
      forOther: true,
    });
    expect(summary.startsWith("Deci: pentru Maria Pop, Consultație pediatrie")).toBe(true);
    expect(confirmedReply(summary, { whatsappSent: false })).toMatch(/^Gata, am făcut programarea pentru Maria Pop, /);
  });
});

describe("family numbers in the prompt", () => {
  const base = {
    practiceName: "Cabinet",
    nowLocal: "marți",
    visitTypes: [],
    providers: [],
  };
  it("lists who else is on the number and whose appointment is whose", () => {
    const prompt = buildReceptionSystemPrompt({
      ...base,
      caller: { givenName: "Elena Pop", hasEmail: false },
      sharedWith: [{ name: "Maria Pop", minor: true }],
      upcomingAppointments: [
        {
          appointmentId: "a1",
          startsAt: "2026-10-26T12:00:00Z",
          startsAtLocal: "luni, 26 octombrie, la 14:00",
          physicianName: "Dr. Ionescu",
          visitTypeName: "Consultație",
          status: "booked",
          patientName: "Maria Pop",
        },
      ],
    });
    expect(prompt).toContain("Pe același număr mai sunt înregistrați: Maria Pop (minor)");
    expect(prompt).toContain("- pentru Maria Pop: Consultație cu Dr. Ionescu");
  });
  it("with several adults on the number, says nobody is known and asks first (D8)", () => {
    const prompt = buildReceptionSystemPrompt({
      ...base,
      caller: null,
      sharedWith: [
        { name: "Elena Pop", minor: false },
        { name: "Ion Pop", minor: false },
      ],
      upcomingAppointments: [],
    });
    expect(prompt).not.toContain("IDENTITATE: pacient CUNOSCUT");
    expect(prompt).toContain("IDENTITATE: pe acest număr sunt mai mulți pacienți");
    expect(prompt).toContain("Pe același număr sunt înregistrați: Elena Pop, Ion Pop");
  });
  it("says the caller has no record when only a child is on the number", () => {
    const prompt = buildReceptionSystemPrompt({
      ...base,
      caller: null,
      sharedWith: [{ name: "Maria Pop", minor: true }],
      upcomingAppointments: [],
    });
    expect(prompt).toContain("apelantul nu are fișă proprie");
    expect(prompt).toContain("Pe același număr sunt înregistrați: Maria Pop (minor)");
  });
});

describe("voice rules for someone else", () => {
  it("asks once, uses forOther and keeps third parties off previousPhone", () => {
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/Programarea este pentru dumneavoastră\s+sau pentru altcineva\?/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/forOther/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/NU folosi previousPhone/);
  });
});
