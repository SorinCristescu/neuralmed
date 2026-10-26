import { describe, expect, it } from "vitest";

import { personaAddendum } from "@/lib/ai/prompts/assistant-persona";
import { buildAssistantSystemPrompt, toolResultForModel } from "@/features/assistant/server/agent";
import { DEFAULT_CONFIG } from "@/features/assistant/server/config";
import { buildGreeting } from "@/features/assistant/greeting";

// TASK-105: the persona is opt-in (custom name), carries the configured
// name, and NEVER drops the automated self-identification.

describe("personaAddendum", () => {
  it("is empty for the unconfigured (default) assistant — plain stays plain", () => {
    expect(personaAddendum(DEFAULT_CONFIG)).toBe("");
  });

  it("a named assistant gets the personality overlay with self-ID retained", () => {
    const addendum = personaAddendum({
      ...DEFAULT_CONFIG,
      assistantName: "Ava",
    });
    expect(addendum).toContain("Te numești Ava");
    expect(addendum).toContain("asistent automat");
    expect(addendum).toContain("nu ascunde niciodată automatizarea");
  });
});

describe("system prompt composition", () => {
  it("the base prompt keeps the CDS line and automated self-ID for any name", () => {
    const system = buildAssistantSystemPrompt({
      physicianName: "Dr. Pop",
      assistantName: "Ava",
      nowLocal: "luni, 20 iulie 2026, 09:00",
    });
    expect(system).toContain("Ești Ava");
    expect(system).toContain("NU oferi diagnostice");
    expect(system).toContain("asistent automat");
    expect(system).toContain("DOAR propuneri");
  });
});

describe("the current page in the prompt", () => {
  it("says where the doctor is, as context, and tells the model to answer from the docs", () => {
    const base = { physicianName: "Dr. A", assistantName: "Ana", nowLocal: "marți, 21 octombrie 2026, 14:00" };
    const prompt = buildAssistantSystemPrompt({ ...base, page: { path: "/account", trail: ["CNAS și semnătură"] } });
    expect(prompt).toContain("Medicul se află acum pe /account › CNAS și semnătură. Este doar context");
    expect(prompt).toContain("Răspunzi DOAR din documentație");
    expect(buildAssistantSystemPrompt(base)).not.toContain("Medicul se află acum pe");
  });
});

describe("what the model sees of a proposal", () => {
  it("drops the patient's phone, which stays on the card for Confirmă", () => {
    const card = {
      ok: true,
      proposal: { kind: "message", patientId: "p1", patientName: "Ion Popescu", patientPhone: "+40722000000", body: "Bună ziua", summary: "Mesaj" },
    };
    const forModel = toolResultForModel("proposeFollowupMessage", card);
    expect(JSON.stringify(forModel)).not.toContain("+40722000000");
    expect(forModel).toEqual({ ok: true, proposal: { kind: "message", patientId: "p1", patientName: "Ion Popescu", body: "Bună ziua", summary: "Mesaj" } });
    expect(card.proposal.patientPhone).toBe("+40722000000");
    expect(toolResultForModel("getSchedule", { items: [] })).toEqual({ items: [] });
  });
});

describe("follow-ups come in the portal", () => {
  it("neither the greeting nor the prompt offers follow-ups as something the assistant handles", () => {
    const greeting = buildGreeting({ assistantName: "Ava", honorific: "none", doctorName: "Pop" });
    const system = buildAssistantSystemPrompt({
      physicianName: "Dr. Pop",
      assistantName: "Ava",
      nowLocal: "luni, 20 iulie 2026, 09:00",
    });
    const persona = personaAddendum({ ...DEFAULT_CONFIG, assistantName: "Ava" });
    for (const text of [greeting, system, persona]) expect(text).not.toMatch(/follow-up/i);
  });
});
