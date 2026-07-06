import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { STARTERS } from "@/features/forms/starters";
import {
  extractNoteFields,
  type MedicationLine,
} from "@/lib/ai/extraction/extract";
import { redactionGate } from "@/lib/ai/redaction/gate";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// TASK-038 Verify (live, cred-gated): "golden-transcript fixture extracts
// correctly against the cardiology starter schema." The transcript goes
// through the REAL gate (with stubbed NER/Haiku layers — no sidecar needed)
// so extraction receives a genuinely branded RedactedTranscript, then a
// real Sonnet call fills the fields.

const hasCreds = Boolean(
  process.env.ANTHROPIC_API_KEY && process.env.DATABASE_URL_TIER1,
);

// A realistic cardiology consultation, already free of PII except the name
// the stub layer redacts.
const GOLDEN =
  "Pacientul Ion Popescu, 58 de ani, se prezintă pentru palpitații și " +
  "oboseală la efort de aproximativ două săptămâni. Fumător, cunoscut cu " +
  "hipertensiune și dislipidemie. La examenul clinic: tensiune arterială " +
  "150 cu 95, frecvență cardiacă 88 pe minut, ritm neregulat, sugestiv de " +
  "fibrilație atrială. Fără sufluri semnificative. Concluzie: fibrilație " +
  "atrială nou diagnosticată. Continuăm metoprolol 50 mg de două ori pe zi " +
  "și începem apixaban 5 mg de două ori pe zi pe termen lung. Regim " +
  "hiposodat, renunțare la fumat. Control cu Holter peste o lună.";

let practiceId = "";

describe.skipIf(!hasCreds)("schema-driven extraction (live, golden transcript)", () => {
  it("extracts the cardiology starter fields correctly", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Extraction",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const schema = STARTERS.cardiology_clinical_note.schema;
    const transcript = await redactionGate(
      { rawText: GOLDEN, practiceId },
      {
        findPersonSpansFn: async () => [
          { start: GOLDEN.indexOf("Ion Popescu"), end: GOLDEN.indexOf("Ion Popescu") + 11, kind: "person" },
        ],
        findResidualSpansFn: async () => [],
      },
    );
    expect(transcript.redactedText).not.toContain("Ion Popescu");

    const fields = await extractNoteFields({ schema, transcript, practiceId });

    // Explicitly stated values land with evidence.
    expect(fields.tensiune_sistolica.value).toBe("150");
    expect(fields.tensiune_diastolica.value).toBe("95");
    expect(fields.frecventa_cardiaca.value).toBe("88");
    expect(fields.ritm.value).toBe("fibrilatie_atriala");
    expect(String(fields.motivul_prezentarii.value)).toMatch(/palpitații/i);

    // Multiselect stays within the schema's option values.
    const risk = fields.factori_de_risc.value as string[];
    expect(risk).toContain("fumat");
    expect(risk).toContain("hta");
    expect(risk).toContain("dislipidemie");

    // icd10 → search terms, never codes (anywhere in the term).
    const terms = fields.diagnostic.value as string[];
    expect(terms.join(" ")).toMatch(/fibrila/i);
    for (const term of terms) {
      expect(term).not.toMatch(/(?<![\p{L}\p{N}])[A-Za-z]\d{2}([.,]\d+)?(?![\p{L}\p{N}])/u);
    }

    // red_flag is never an invented positive: the transcript reports no
    // alarm signs, so anything but true is acceptable.
    expect(fields.semne_de_alarma.value).not.toBe(true);

    // medication → structured, per-line-confirmable.
    const lines = fields.tratament.value as MedicationLine[];
    const drugs = lines.map((l) => l.drug.toLowerCase());
    expect(drugs.some((d) => d.includes("metoprolol"))).toBe(true);
    expect(drugs.some((d) => d.includes("apixaban"))).toBe(true);
    const metoprolol = lines.find((l) => l.drug.toLowerCase().includes("metoprolol"))!;
    expect(metoprolol.dose).toMatch(/50/);

    // FR-010: absent information is NOT invented — the transcript names no
    // follow-up DATE (only "peste o lună"), so the date field must be null
    // or, if the model resolves it, at least well-formed; and every evidence
    // string is verbatim.
    const dataControl = fields.data_control.value;
    if (dataControl !== null) {
      expect(String(dataControl)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
    for (const [, entry] of Object.entries(fields)) {
      if (entry.evidence !== null) {
        expect(transcript.redactedText).toContain(entry.evidence);
      }
      expect(entry.status).toBe("pending");
    }
  }, 120_000);

  afterAll(async () => {
    if (practiceId) {
      await db1.delete(practices).where(eq(practices.id, practiceId));
    }
  });
});
