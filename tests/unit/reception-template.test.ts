import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  DEFAULT_RECEPTION_TEMPLATE,
  buildReceptionSystemPrompt,
  missingPlaceholders,
  renderReceptionTemplate,
} from "@/lib/ai/prompts/reception";

// The reception prompt became an editable template (Configurare recepție).
// The default template must reproduce the pre-template prompt byte for byte:
// tests/fixtures/reception-prompt-v1.json was rendered by the old function
// (its opening line since edited with the template: no WhatsApp, ADR-0002).

const fixtures = JSON.parse(readFileSync("tests/fixtures/reception-prompt-v1.json", "utf8")) as Record<
  string,
  { input: Parameters<typeof buildReceptionSystemPrompt>[0]; prompt: string }
>;

describe("reception prompt template", () => {
  for (const [name, f] of Object.entries(fixtures)) {
    it(`default template = the old prompt (${name})`, () => {
      expect(buildReceptionSystemPrompt(f.input)).toBe(f.prompt);
    });
  }

  it("the default template never mentions WhatsApp", () => {
    expect(DEFAULT_RECEPTION_TEMPLATE).not.toMatch(/whatsapp/i);
  });

  it("the default template keeps every placeholder", () => {
    expect(missingPlaceholders(DEFAULT_RECEPTION_TEMPLATE)).toEqual([]);
  });

  it("reports placeholders an edit removed", () => {
    expect(missingPlaceholders("Salut {{practiceName}}")).toContain("visitTypes");
  });

  it("renders known placeholders and leaves unknown ones visible", () => {
    expect(renderReceptionTemplate("{{practiceName}} · {{nope}}", { practiceName: "Cabinet" })).toBe("Cabinet · {{nope}}");
  });

  it("an edited template is used as given", () => {
    const f = Object.values(fixtures)[0];
    expect(buildReceptionSystemPrompt(f.input, "Doar {{practiceName}}.")).toBe(`Doar ${f.input.practiceName}.`);
  });
});
