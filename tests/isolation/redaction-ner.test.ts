import { describe, expect, it } from "vitest";

import { findRegexSpans } from "@/lib/ai/redaction/regex";
import { findPersonSpans } from "@/lib/ai/redaction/spacy-client";
import { applyRedactions } from "@/lib/ai/redaction/spans";

// TASK-036 Verify (live, cred-gated): "fixture texts with CNPs/names/phones
// fully caught." Runs against a real redaction sidecar — locally:
//   cd services/redaction && REDACTION_TOKEN=dev-token .venv/bin/uvicorn main:app --port 8080
// with REDACTION_SERVICE_URL/TOKEN in .env.local.

const hasService = Boolean(
  process.env.REDACTION_SERVICE_URL && process.env.REDACTION_SERVICE_TOKEN,
);

// Realistic RO consultation snippets — every PII item listed must vanish.
const FIXTURES: { text: string; mustCatch: string[] }[] = [
  {
    text:
      "Pacientul Ion Popescu, CNP 1960315030019, se prezintă pentru palpitații. " +
      "Îl sunăm la 0722 123 456 după rezultate.",
    mustCatch: ["Ion Popescu", "1960315030019", "0722 123 456"],
  },
  {
    text:
      "Doamna Maria Ionescu revine la control; soțul, domnul Ionescu, " +
      "confirmă programarea la +40 745 000 111.",
    mustCatch: ["Maria Ionescu", "+40 745 000 111"],
  },
  {
    text:
      "Recomand consult la doctorul Andrei Georgescu de la Fundeni; " +
      "pacienta rămâne pe metoprolol 50 mg.",
    mustCatch: ["Andrei Georgescu"],
  },
];

describe.skipIf(!hasService)("redaction layers 1+2 (live spaCy service)", () => {
  it("catches every fixture name, CNP and phone", async () => {
    for (const fixture of FIXTURES) {
      const [personSpans, regexSpans] = await Promise.all([
        findPersonSpans(fixture.text),
        Promise.resolve(findRegexSpans(fixture.text)),
      ]);
      const { redactedText, map } = applyRedactions(fixture.text, [
        ...personSpans,
        ...regexSpans,
      ]);

      for (const pii of fixture.mustCatch) {
        expect(redactedText).not.toContain(pii);
        // …and the map is reversible: each PII value sits inside some
        // original (spans may be wider, e.g. "Pacientul Ion Popescu").
        expect(map.some((m) => m.original.includes(pii))).toBe(true);
      }
    }
  }, 30_000);

  it("keeps medication and measurements intact", async () => {
    const text = "Pacienta Elena Radu: TA 140/90 mmHg, atorvastatină 20 mg seara.";
    const spans = [...(await findPersonSpans(text)), ...findRegexSpans(text)];
    const { redactedText } = applyRedactions(text, spans);
    expect(redactedText).toContain("TA 140/90 mmHg");
    expect(redactedText).toContain("atorvastatină 20 mg");
    expect(redactedText).not.toContain("Elena Radu");
  });

  it("fails closed on a bad token", async () => {
    const original = process.env.REDACTION_SERVICE_TOKEN;
    process.env.REDACTION_SERVICE_TOKEN = "wrong-token";
    try {
      await expect(findPersonSpans("Ion Popescu")).rejects.toThrow(/HTTP 401/);
    } finally {
      process.env.REDACTION_SERVICE_TOKEN = original;
    }
  });
});
