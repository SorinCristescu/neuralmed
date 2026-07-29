import { sql } from "drizzle-orm";

import { inngest } from "@/inngest/client";
import {
  getLabDocumentForContext,
  type DocStore,
} from "@/features/lab/server/documents";
import { matchLabTest } from "@/features/lab/server/match";
import { addLabResultForContext } from "@/features/lab/server/results";
import {
  EXTRACT_LAB_RESULTS_TOOL,
  LAB_EXTRACTION_SYSTEM,
  readLabExtraction,
  type LabExtraction,
} from "@/lib/ai/prompts/lab-extraction";
import { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// lab/document.uploaded → read the bulletin with Sonnet → nomenclator-match
// each printed test → insert DRAFT lab_results rows (0056/0057).
//
// The safety shape, in one paragraph: the model only TRANSCRIBES (prompt
// forbids computing/judging); every extracted value lands as status='draft',
// so the existing per-value „Confirmă valoarea" gate — a human, against the
// original document in the same tab — is what makes anything real. The
// document reaches the model under 'authorizedPhysicianContext': the treating
// physician uploaded it themselves, and the job re-reads it under that
// physician's audited context. Catalogue matching is deterministic code
// (match.ts), never the model.
//
// Failure discipline mirrors draft-form-from-upload: permanent failures
// (unreadable, non-conforming output) are return values ending the run — the
// draft column simply stays empty and manual entry remains. Only transient
// errors throw into Inngest's retries; the 0057 provenance check makes a
// retried run idempotent.

function physicianContext(
  practiceId: string,
  physicianId: string,
): PracticeContext {
  return {
    practiceId,
    memberId: physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };
}

// Exported for the isolation test; `runClaudeFn` and `store` are the seams.
type ExtractDeps = { runClaudeFn?: typeof runClaude; store?: DocStore };

export async function extractFromDocument(
  ctx: PracticeContext,
  documentId: string,
  deps: ExtractDeps = {},
): Promise<
  | { ok: true; extraction: LabExtraction; fileName: string }
  | { ok: false; reason: string }
> {
  const runClaudeFn = deps.runClaudeFn ?? runClaude;
  const doc = await getLabDocumentForContext(ctx, { documentId }, deps.store);
  if (!doc) return { ok: false, reason: "Documentul nu a fost găsit." };

  const data = Buffer.from(doc.bytes).toString("base64");
  const block =
    doc.contentType === "application/pdf"
      ? ({
          type: "document" as const,
          source: {
            type: "base64" as const,
            media_type: "application/pdf" as const,
            data,
          },
        } as const)
      : ({
          type: "image" as const,
          source: {
            type: "base64" as const,
            media_type: doc.contentType as "image/jpeg" | "image/png" | "image/webp",
            data,
          },
        } as const);

  const response = await runClaudeFn({
    task: "lab_extract",
    source: "authorizedPhysicianContext",
    practiceId: ctx.practiceId,
    system: LAB_EXTRACTION_SYSTEM,
    messages: [
      {
        role: "user",
        content: [
          block,
          {
            type: "text",
            text: "Transcrie analizele din acest buletin, exact cum sunt tipărite.",
          },
        ],
      },
    ],
    tools: [EXTRACT_LAB_RESULTS_TOOL],
    toolChoice: { type: "tool", name: "report_lab_results" },
    maxTokens: 8192,
  });

  const extraction = readLabExtraction(response);
  if (!extraction) {
    return { ok: false, reason: "Rezultatul extras nu a fost valid." };
  }
  return { ok: true, extraction, fileName: doc.fileName };
}

// Insert the extracted values as drafts. Idempotent by provenance: values
// citing this document already present ⇒ a retried run inserts nothing.
export async function persistExtraction(
  ctx: PracticeContext,
  input: { documentId: string; patientId: string; extraction: LabExtraction },
): Promise<{ inserted: number; skipped: boolean }> {
  const existing = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_result.read",
      resourceTable: "tier2.lab_results",
      patientId: input.patientId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select 1 from tier2.lab_results
        where source_document_id = ${input.documentId}
        limit 1
      `)) as unknown as unknown[],
  );
  if (existing.length > 0) return { inserted: 0, skipped: true };

  const collectedAt =
    input.extraction.collectedAt ?? new Date().toISOString().slice(0, 10);
  const performedByLab = input.extraction.performedByLab ?? "necunoscut";

  let inserted = 0;
  for (const r of input.extraction.results) {
    // Deterministic nomenclator link; below threshold stays free-text.
    const match = await matchLabTest(r.testName, { preferLab: performedByLab });
    const result = await addLabResultForContext(ctx, {
      patientId: input.patientId,
      labTestRef: match?.id ?? null,
      testName: r.testName,
      performedByLab,
      collectedAt,
      valueText: r.valueText,
      unit: r.unit ?? null,
      referenceRange: r.referenceRange ?? null,
      // test_name stays the PRINTED name; the link is a suggestion the note
      // surfaces, so a fuzzy mismatch never changes what the doctor reads.
      preservePrintedName: true,
      note: match ? `Catalog: ${match.name}` : null,
      sourceDocumentId: input.documentId,
    });
    if (result.ok) inserted++;
  }
  return { inserted, skipped: false };
}

export const extractLabDocument = inngest.createFunction(
  {
    id: "extract-lab-document",
    retries: 2,
    triggers: [{ event: "lab/document.uploaded" }],
  },
  async ({ event, step }) => {
    const { practiceId, physicianId, patientId, documentId } = event.data as {
      practiceId: string;
      physicianId: string;
      patientId: string;
      documentId: string;
    };
    const ctx = physicianContext(practiceId, physicianId);

    const extracted = await step.run("extract", () =>
      extractFromDocument(ctx, documentId),
    );
    if (!extracted.ok) {
      return { ok: false as const, documentId, reason: extracted.reason };
    }
    if (extracted.extraction.results.length === 0) {
      return { ok: true as const, documentId, inserted: 0 };
    }

    const persisted = await step.run("persist-drafts", () =>
      persistExtraction(ctx, {
        documentId,
        patientId,
        extraction: extracted.extraction,
      }),
    );
    return { ok: true as const, documentId, ...persisted };
  },
);
