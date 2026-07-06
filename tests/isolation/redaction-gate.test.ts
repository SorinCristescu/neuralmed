import { randomUUID } from "node:crypto";

import { afterAll, describe, expect, it } from "vitest";

import { redactionGate } from "@/lib/ai/redaction/gate";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { eq } from "drizzle-orm";

// TASK-037 live verification: the FULL three-layer gate (regex + running
// spaCy sidecar + real Haiku call) on a realistic consultation snippet.
// Cred-gated — locally:
//   cd services/redaction && REDACTION_TOKEN=dev-token .venv/bin/uvicorn main:app --port 8080
// plus REDACTION_SERVICE_URL/TOKEN and ANTHROPIC_API_KEY in the env.

const hasCreds = Boolean(
  process.env.REDACTION_SERVICE_URL &&
    process.env.REDACTION_SERVICE_TOKEN &&
    process.env.ANTHROPIC_API_KEY &&
    process.env.DATABASE_URL_TIER1,
);

let practiceId = "";

describe.skipIf(!hasCreds)("redaction gate — full pipeline (live)", () => {
  it("redacts a realistic consultation end to end", async () => {
    // ai_usage accounting FKs a real practice row.
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Redaction",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const raw =
      "Pacientul Ion Popescu, CNP 1960315030019, 58 de ani, se prezintă cu " +
      "palpitații. Soția, doamna Popescu, sună de pe 0722 123 456 pentru " +
      "rezultate. TA 150/95 mmHg, AV 88/min. Continuă metoprolol 50 mg de " +
      "două ori pe zi și apixaban 5 mg. Recomand Holter și control într-o lună.";

    const result = await redactionGate({ rawText: raw, practiceId });

    // PII gone — including the bare-surname reference (the Haiku layer's
    // whole reason to exist).
    for (const pii of ["Ion Popescu", "Popescu", "1960315030019", "0722 123 456"]) {
      expect(result.redactedText).not.toContain(pii);
    }
    // Clinical content intact.
    for (const clinical of [
      "TA 150/95 mmHg",
      "metoprolol 50 mg",
      "apixaban 5 mg",
      "Holter",
    ]) {
      expect(result.redactedText).toContain(clinical);
    }
    // Reversible.
    let restored = result.redactedText;
    for (const entry of result.map) {
      restored = restored.replaceAll(entry.placeholder, entry.original);
    }
    expect(restored).toBe(raw);
  }, 60_000);

  afterAll(async () => {
    if (practiceId) {
      await db1.delete(practices).where(eq(practices.id, practiceId));
    }
  });
});
