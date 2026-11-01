import { eq } from "drizzle-orm";

import { inngest } from "@/inngest/client";
import {
  FORM_DRAFTING_SYSTEM,
  PROPOSE_FORM_SCHEMA_TOOL,
  retryTurns,
} from "@/lib/ai/prompts/form-drafting";
import { runClaude } from "@/lib/ai/client";
import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import { draftingContent, hasReadableText, readPdf, type DocumentSource } from "@/features/forms/scan";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions } from "@/lib/db/tier1/schema";
import { FORM_UPLOADS_BUCKET, storageAdmin } from "@/lib/storage/client";

// form.upload.ready → parse document → Sonnet tool-use → validated
// FormSchema draft on the ai_upload template (TASK-023, FR-002). A PDF with
// no text layer (a scan) goes to the model as the PDF itself, up to
// MAX_SCANNED_PAGES (7.9, features/forms/scan.ts).
//
// Failure discipline: PERMANENT failures (unreadable file, no text,
// twice-invalid schema) are step *return values*, not exceptions — they
// flow to mark-failed, set the template's draft_error (surfaced in the
// builder with starter/manual alternatives, US-002 edge) and finish the
// run. Only transient errors (network, 5xx) throw, so Inngest's retries
// are spent where retrying can help. The AI result never auto-publishes:
// it lands as the working draft the physician reviews in the builder.

type StepOutcome<T> = { ok: true; value: T } | { ok: false; reason: string };

// Exported for the live integration test (tests/isolation) — the Inngest
// transport is Inngest's contract; these two are ours.
async function downloadUpload(uploadId: string): Promise<Uint8Array | null> {
  const { data, error } = await storageAdmin.storage
    .from(FORM_UPLOADS_BUCKET)
    .download(uploadId);
  if (error || !data) return null;
  return new Uint8Array(await data.arrayBuffer());
}

export async function extractDocumentText(
  uploadId: string,
): Promise<StepOutcome<DocumentSource>> {
  const bytes = await downloadUpload(uploadId);
  if (!bytes) {
    return { ok: false, reason: "Documentul încărcat nu a putut fi citit." };
  }

  try {
    if (uploadId.endsWith(".pdf")) {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(bytes);
      const result = await extractText(pdf, { mergePages: true });
      // No text layer → a scan, read as a document by the drafting step.
      return readPdf({ text: result.text, pages: result.totalPages });
    }
    // .docx via mammoth. Legacy .doc parses only occasionally — a failure
    // falls through to the permanent path with the manual/starter offer.
    const mammoth = (await import("mammoth")).default;
    const result = await mammoth.extractRawText({
      buffer: Buffer.from(bytes),
    });
    if (!hasReadableText(result.value)) {
      return { ok: false, reason: "Documentul nu conține text lizibil." };
    }
    return { ok: true, value: { kind: "text", text: result.value } };
  } catch {
    return {
      ok: false,
      reason:
        "Documentul nu a putut fi interpretat (fișier corupt sau format vechi).",
    };
  }
}

function toolInput(
  response: Awaited<ReturnType<typeof runClaude>>,
): unknown | null {
  const block = response.content.find((b) => b.type === "tool_use");
  return block && block.type === "tool_use" ? block.input : null;
}

export async function draftSchema(
  practiceId: string,
  source: DocumentSource,
  uploadId: string,
): Promise<StepOutcome<FormSchema>> {
  let content: ReturnType<typeof draftingContent>;
  if (source.kind === "text") {
    content = draftingContent(source);
  } else {
    // The scan itself, downloaded here rather than carried through a step.
    const bytes = await downloadUpload(uploadId);
    if (!bytes) {
      return { ok: false, reason: "Documentul încărcat nu a putut fi citit." };
    }
    content = draftingContent({ kind: "document", base64: Buffer.from(bytes).toString("base64") });
  }
  const messages = [{ role: "user" as const, content }];
  const first = await runClaude({
    task: "form_draft",
    source: "tier1", // the practice's own template document — not patient data
    practiceId,
    system: FORM_DRAFTING_SYSTEM,
    messages,
    tools: [PROPOSE_FORM_SCHEMA_TOOL],
    toolChoice: { type: "tool", name: "propose_form_schema" },
  });

  const firstInput = toolInput(first);
  const attempt = parseFormSchema(firstInput);
  if (attempt.success) return { ok: true, value: attempt.data };

  // One retry with the validation errors as feedback (per TASK-023).
  const errors = attempt.error.issues
    .map((i) => `- ${i.path.join(".")}: ${i.message}`)
    .join("\n");
  const second = await runClaude({
    task: "form_draft",
    source: "tier1",
    practiceId,
    system: FORM_DRAFTING_SYSTEM,
    messages: [...messages, ...retryTurns(first.content, errors)],
    tools: [PROPOSE_FORM_SCHEMA_TOOL],
    toolChoice: { type: "tool", name: "propose_form_schema" },
  });

  const retried = parseFormSchema(toolInput(second));
  if (retried.success) return { ok: true, value: retried.data };
  return {
    ok: false,
    reason: "AI nu a putut produce o schemă validă din acest document.",
  };
}

export const draftFormFromUpload = inngest.createFunction(
  {
    id: "draft-form-from-upload",
    retries: 2,
    triggers: [{ event: "form.upload.ready" }],
  },
  async ({ event, step }) => {
    const { uploadId, templateId, practiceId } = event.data as {
      uploadId: string;
      templateId: string;
      practiceId: string;
    };

    async function markFailed(reason: string) {
      await step.run("mark-failed", async () => {
        await db1
          .update(formTemplates)
          .set({ draftError: reason })
          .where(eq(formTemplates.id, templateId));
      });
      return { ok: false as const, templateId, reason };
    }

    const extracted = await step.run("extract-text", () =>
      extractDocumentText(uploadId),
    );
    if (!extracted.ok) return markFailed(extracted.reason);

    const drafted = await step.run("draft-schema", () =>
      draftSchema(practiceId, extracted.value, uploadId),
    );
    if (!drafted.ok) return markFailed(drafted.reason);

    await step.run("save-draft", async () => {
      const template = await db1.query.formTemplates.findFirst({
        where: eq(formTemplates.id, templateId),
      });
      if (!template) return; // deleted meanwhile — nothing to do
      await db1
        .insert(formTemplateVersions)
        .values({
          templateId,
          version: template.currentVersion + 1,
          schema: drafted.value,
        })
        .onConflictDoUpdate({
          target: [
            formTemplateVersions.templateId,
            formTemplateVersions.version,
          ],
          set: { schema: drafted.value },
        });
      await db1
        .update(formTemplates)
        .set({ draftError: null })
        .where(eq(formTemplates.id, templateId));
    });

    return { ok: true as const, templateId };
  },
);
