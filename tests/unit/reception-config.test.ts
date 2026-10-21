import { describe, expect, it } from "vitest";

import {
  RECEPTION_CONFIG_DEFAULTS,
  renderOpeningLine,
  resolveReceptionConfig,
} from "@/features/reception/config/defaults";
import { parseReceptionConfig, publishIssues } from "@/features/reception/config/schema";
import { voiceOpeningLine } from "@/lib/ai/prompts/reception-voice";

describe("reception config", () => {
  it("an empty config is exactly the code", () => {
    const r = resolveReceptionConfig({});
    expect(r).toEqual(RECEPTION_CONFIG_DEFAULTS);
    expect(renderOpeningLine(r, "Cabinet Demo")).toBe(voiceOpeningLine("Cabinet Demo"));
  });

  it("overrides only the fields that are set", () => {
    const r = resolveReceptionConfig({ phrases: { decline: "Bine, nu am schimbat nimic." }, failedTurnsBeforeHandoff: 3 });
    expect(r.phrases.decline).toBe("Bine, nu am schimbat nimic.");
    expect(r.phrases.handoff).toBe(RECEPTION_CONFIG_DEFAULTS.phrases.handoff);
    expect(r.failedTurnsBeforeHandoff).toBe(3);
    expect(r.basePrompt).toBe(RECEPTION_CONFIG_DEFAULTS.basePrompt);
  });

  it("garbage in storage degrades to the code defaults", () => {
    expect(parseReceptionConfig({ model: "gpt-9" })).toEqual({});
    expect(parseReceptionConfig(null)).toEqual({});
  });

  it("blocks publishing a prompt without its placeholders, a greeting without the AI disclosure, an emergency line without 112", () => {
    const issues = publishIssues({
      basePrompt: "x".repeat(250),
      openingLine: "Bună ziua, cabinetul {{greetingName}}.",
      phrases: { emergency: "Sunați la medic." },
    });
    expect(issues.join(" ")).toMatch(/\{\{visitTypes\}\}/);
    expect(issues.join(" ")).toMatch(/asistent automat/);
    expect(issues.join(" ")).toMatch(/112/);
    expect(publishIssues({})).toEqual([]);
    expect(publishIssues({ openingLine: RECEPTION_CONFIG_DEFAULTS.openingLine })).toEqual([]);
  });
});
