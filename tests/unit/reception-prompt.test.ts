import { describe, expect, it } from "vitest";

import {
  buildReceptionSystemPrompt,
  RECEPTION_FALLBACK_RO,
  RECEPTION_HANDOFF_RO,
  receptionGreeting,
  transparencyLine,
} from "@/lib/ai/prompts/reception";

// TASK-051: the fixed copy and the system prompt surface.

const PROMPT_INPUT = {
  practiceName: "Cabinet Test",
  nowLocal: "marți, 14 iulie 2026, 19:30",
  visitTypes: [
    {
      id: "11111111-1111-1111-1111-111111111111",
      name: "Consultație cardiologie",
      specialty: "cardiologie",
      durationMin: 30,
    },
  ],
  providers: [
    {
      physicianId: "22222222-2222-2222-2222-222222222222",
      name: "Dr. Ionescu",
      specialty: "cardiologie",
    },
  ],
  upcomingAppointments: [
    {
      appointmentId: "33333333-3333-3333-3333-333333333333",
      startsAt: "2026-07-20T07:00:00.000Z",
      startsAtLocal: "luni, 20 iulie, 10:00",
      physicianName: "Dr. Ionescu",
      visitTypeName: "Consultație cardiologie",
      status: "booked",
    },
  ],
};

describe("buildReceptionSystemPrompt", () => {
  const prompt = buildReceptionSystemPrompt(PROMPT_INPUT);

  it("carries the practice identity, clock and the hard rules", () => {
    expect(prompt).toContain("Cabinet Test");
    expect(prompt).toContain("marți, 14 iulie 2026, 19:30");
    expect(prompt).toContain("112");
    expect(prompt).toContain("NU oferi NICIODATĂ sfaturi medicale");
    expect(prompt).toContain("Nu cere CNP");
  });

  it("lists visit types, providers and existing appointments with their ids", () => {
    expect(prompt).toContain("11111111-1111-1111-1111-111111111111");
    expect(prompt).toContain("Dr. Ionescu");
    expect(prompt).toContain("22222222-2222-2222-2222-222222222222");
    expect(prompt).toContain("33333333-3333-3333-3333-333333333333");
  });

  it("shows appointments in local wall-clock, never raw ISO", () => {
    // The model reads this line back to the patient — a raw UTC stamp would
    // invite the 3-hour-off conversion the assistant side already exhibited.
    expect(prompt).toContain("luni, 20 iulie, 10:00");
    expect(prompt).not.toContain("2026-07-20T07:00:00.000Z");
  });

  it("shows '(niciuna)' when the patient has no upcoming appointments", () => {
    expect(
      buildReceptionSystemPrompt({ ...PROMPT_INPUT, upcomingAppointments: [] }),
    ).toContain("(niciuna)");
  });
});

describe("fixed reception copy", () => {
  it("transparency line names the practice and the virtual-assistant role", () => {
    const line = transparencyLine("Cabinet Test");
    expect(line).toContain("Cabinet Test");
    expect(line).toContain("asistentul virtual");
  });

  it("the disclosure greeting is the transparency line plus an invitation", () => {
    const greeting = receptionGreeting("Cabinet Test");
    expect(greeting).toContain(transparencyLine("Cabinet Test"));
    expect(greeting).not.toMatch(/[&<>]/);
  });

  it("fallback and handoff copy stay TwiML-safe", () => {
    for (const copy of [RECEPTION_FALLBACK_RO, RECEPTION_HANDOFF_RO]) {
      expect(copy).not.toMatch(/[&<>]/);
      expect(copy.length).toBeGreaterThan(20);
    }
  });
});
