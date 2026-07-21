import { describe, expect, it } from "vitest";

import { personaAddendum } from "@/lib/ai/prompts/assistant-persona";
import { buildAssistantSystemPrompt } from "@/features/assistant/server/agent";
import { DEFAULT_CONFIG } from "@/features/assistant/server/config";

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
