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
  caller: { givenName: "Ion", hasEmail: false },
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

  it("states a KNOWN caller by name and does not re-ask for it", () => {
    expect(prompt).toContain("IDENTITATE: pacient CUNOSCUT — Ion");
    expect(prompt).toContain("nu are email în fișă");
    // P8 used to say "Cere acum numele complet" — a returning patient being
    // asked their name on every call is the behaviour this replaces.
    expect(prompt).not.toContain("Cere acum numele complet");
    expect(prompt).toContain("a doua oară");
  });

  it("states an UNKNOWN caller as unknown rather than staying silent", () => {
    // Omitting identity would leave the model free to assume, and assuming a
    // returning patient is how a stranger gets greeted by someone else's name.
    const unknown = buildReceptionSystemPrompt({ ...PROMPT_INPUT, caller: null });
    // Anchored on the IDENTITATE line: the I1/I2 instructions name both states
    // in every prompt, so a bare substring cannot tell them apart.
    expect(unknown).toContain("IDENTITATE: pacient NECUNOSCUT");
    expect(unknown).not.toContain("IDENTITATE: pacient CUNOSCUT");
  });

  it("forbids confirming whether a number or name is in the database", () => {
    expect(prompt).toContain("Nu spune niciodată pacientului dacă un număr sau un nume");
  });

  it("makes the reschedule/cancel path pick an id from the injected list", () => {
    expect(prompt).toContain("REPROGRAMARE SAU ANULARE");
    expect(prompt).toContain("niciodată un id");
  });

  it("keeps email optional and non-blocking", () => {
    expect(prompt).toContain("emailul nu blochează");
    expect(prompt).toContain("adresa de email");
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

describe("voice addendum — one read-back only", async () => {
  const { VOICE_SYSTEM_ADDENDUM } = await import("@/lib/ai/prompts/reception-voice");
  it("does not ask the model for its own «Să confirm» before the system read-back", () => {
    expect(VOICE_SYSTEM_ADDENDUM).not.toMatch(/Confirmă verbal/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/NU cere tu confirmarea/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/stage_reschedule/);
  });
});

describe("voice addendum — titles, doctors, one question", async () => {
  const { VOICE_SYSTEM_ADDENDUM } = await import("@/lib/ai/prompts/reception-voice");
  it("keeps the patient's title for the patient and talks about doctors in the third person", () => {
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/PACIENTULUI cu „domnule”/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/Despre MEDICI vorbești doar la persoana a treia/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/O singură întrebare pe replică/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/\[întrerupt de pacient\]/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/2–3 ore libere/);
    expect(VOICE_SYSTEM_ADDENDUM).toMatch(/dimineața, la prânz sau după-amiaza/);
  });
});
