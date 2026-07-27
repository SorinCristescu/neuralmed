import { describe, expect, it } from "vitest";

import { emptyExtraction } from "@/lib/ai/extraction/extract";
import { sttMode } from "@/lib/stt/dispatch";
import type { FormSchema } from "@/features/forms/schema";

// TASK-039: the pipeline's pure decision points. The Inngest wiring is
// exercised end to end in dev (STT stub) and the tier2 writes are covered by
// the isolation suite; here we pin the degraded-draft contract and the STT
// provider selection.

describe("sttMode", () => {
  it("prefers ElevenLabs when the key AND the webhook secret exist", () => {
    expect(
      sttMode({
        ELEVENLABS_API_KEY: "el_x",
        ELEVENLABS_STT_WEBHOOK_SECRET: "whsec_x",
        STT_STUB: "1",
        NODE_ENV: "development",
      }),
    ).toBe("elevenlabs");
    expect(
      sttMode({
        ELEVENLABS_API_KEY: "el_x",
        ELEVENLABS_STT_WEBHOOK_SECRET: "whsec_x",
        NODE_ENV: "production",
      }),
    ).toBe("elevenlabs");
  });

  it("a key without the webhook secret can never finish a transcript — falls through", () => {
    // The callback is the only way a batch transcript comes back, and an
    // unverifiable callback is rejected — so this must NOT select elevenlabs.
    expect(
      sttMode({ ELEVENLABS_API_KEY: "el_x", STT_STUB: "1", NODE_ENV: "development" }),
    ).toBe("stub");
    expect(sttMode({ ELEVENLABS_API_KEY: "el_x", NODE_ENV: "production" })).toBe(
      "unconfigured",
    );
  });

  it("allows the stub only outside production", () => {
    expect(sttMode({ STT_STUB: "1", NODE_ENV: "development" })).toBe("stub");
    // A stub in production would fabricate clinical text — never.
    expect(sttMode({ STT_STUB: "1", NODE_ENV: "production" })).toBe(
      "unconfigured",
    );
  });

  it("reports unconfigured when neither is available", () => {
    expect(sttMode({ NODE_ENV: "development" })).toBe("unconfigured");
  });
});

describe("emptyExtraction", () => {
  it("produces the contract degraded draft: every field 'not found', pending", () => {
    const schema: FormSchema = {
      version: 1,
      fields: [
        { key: "sec", type: "section", label: "Anamneză" },
        { key: "motiv", type: "text", label: "Motivul prezentării" },
        { key: "diagnostic", type: "icd10", label: "Diagnostic" },
      ],
    } as unknown as FormSchema;

    const result = emptyExtraction(schema);
    // Sections are layout, not data — no entry.
    expect(Object.keys(result)).toEqual(["motiv", "diagnostic"]);
    for (const entry of Object.values(result)) {
      expect(entry).toEqual({
        value: null,
        confidence: 0,
        evidence: null,
        status: "pending",
      });
    }
  });
});
