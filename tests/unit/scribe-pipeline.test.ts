import { describe, expect, it } from "vitest";

import { emptyExtraction } from "@/lib/ai/extraction/extract";
import { sttMode } from "@/lib/stt/dispatch";
import type { FormSchema } from "@/features/forms/schema";

// TASK-039: the pipeline's pure decision points. The Inngest wiring is
// exercised end to end in dev (STT stub) and the tier2 writes are covered by
// the isolation suite; here we pin the degraded-draft contract and the STT
// provider selection.

describe("sttMode", () => {
  it("prefers Deepgram when the key AND the public callback URL exist", () => {
    expect(
      sttMode({
        DEEPGRAM_API_KEY: "dg_x",
        APP_URL: "https://app.example.com",
        STT_STUB: "1",
        NODE_ENV: "development",
      }),
    ).toBe("deepgram");
    expect(
      sttMode({
        DEEPGRAM_API_KEY: "dg_x",
        APP_URL: "https://app.example.com",
        NODE_ENV: "production",
      }),
    ).toBe("deepgram");
  });

  it("a key without APP_URL cannot receive callbacks — falls through", () => {
    expect(
      sttMode({ DEEPGRAM_API_KEY: "dg_x", STT_STUB: "1", NODE_ENV: "development" }),
    ).toBe("stub");
    expect(sttMode({ DEEPGRAM_API_KEY: "dg_x", NODE_ENV: "production" })).toBe(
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
