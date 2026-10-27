import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { runClaude } from "@/lib/ai/client";
import {
  buildClassifyMessages,
  CLASSIFY_SYSTEM,
  CLASSIFY_TOOL,
  readClassification,
  type FollowupClass,
} from "@/lib/ai/prompts/classification";
import { createSystemTask } from "@/features/tasks/server/tasks";
import { detectRedFlags, displayAnswer } from "@/features/forms/red-flags";
import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import { trackServer } from "@/lib/analytics-server";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplateVersions } from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// Follow-up response classification (TASK-062, FR-023). Consumes
// `followup.responded`. Three response shapes:
//   · a STRUCTURED quick-reply (WhatsApp era) maps deterministically
//     (well → stable, needs_help → needs_attention);
//   · the follow-up FORM answered in the patient portal (#93): a marked
//     red-flag field is urgent at once, no model; otherwise the questions and
//     answers go to Haiku's triage;
//   · FREE TEXT goes to Haiku's 3-way triage.
// ANYTHING ambiguous resolves to needs_attention (never stable). Then:
//   stable          → log only, status 'closed'. No task.
//   needs_attention → physician task (source followup_attention),
//                     status 'escalated'.
//   urgent          → HIGH priority physician task (source followup_urgent),
//                     status 'escalated'.
// The physician notification is the in-app task (content-full, tier2).
// Nothing goes to the patient: a 112 message on an urgent follow-up was
// removed at the user's decision (#54). Web push is TASK-063.

type FollowupRow = {
  patient_id: string;
  physician_id: string;
  visit_id: string;
  status: string;
  response: { choice?: string; freeText?: string; answers?: Record<string, unknown> } | null;
  template_version_id: string;
};

const STRUCTURED_MAP: Record<string, FollowupClass> = {
  well: "stable",
  needs_help: "needs_attention",
};

export type ClassifyResult =
  | { ok: true; classification: FollowupClass; taskCreated: boolean }
  | { ok: false; reason: "gone" | "already_classified" };

async function classifyFreeText(
  practiceId: string,
  question: string,
  reply: string,
  runClaudeFn: typeof runClaude,
): Promise<FollowupClass> {
  const response = await runClaudeFn({
    task: "classify",
    source: "patient_direct", // the patient's own words, addressed to the clinic
    practiceId,
    system: CLASSIFY_SYSTEM,
    messages: buildClassifyMessages(question, reply),
    tools: [CLASSIFY_TOOL],
    toolChoice: { type: "tool", name: "classify_followup" },
    maxTokens: 128,
  });
  return readClassification(response.content);
}

/**
 * The follow-up form answered in the portal (#93). A marked red-flag field is
 * urgent without asking the model (fail loud, red-flags.ts); otherwise every
 * question with its answer goes to the triage. No schema, or nothing
 * answered, is not "fine": needs_attention.
 */
async function classifyFormAnswers(
  practiceId: string,
  schema: FormSchema | null,
  answers: Record<string, unknown>,
  runClaudeFn: typeof runClaude,
): Promise<FollowupClass> {
  if (!schema) return "needs_attention";
  if (detectRedFlags(schema, answers).length > 0) return "urgent";
  const lines = schema.fields
    .filter((field) => field.type !== "section")
    .flatMap((field) => {
      const value = answers[field.key];
      if (value === undefined || value === null || value === "" || (Array.isArray(value) && value.length === 0)) return [];
      return [`${field.label} — ${displayAnswer(field, value)}`];
    });
  if (lines.length === 0) return "needs_attention";
  return classifyFreeText(practiceId, schema.title ?? "Cum vă simțiți după consultație?", lines.join("\n"), runClaudeFn);
}

export async function classifyFollowupResponse(
  params: { followupId: string; practiceId: string },
  deps: { runClaudeFn?: typeof runClaude } = {},
): Promise<ClassifyResult> {
  const runClaudeFn = deps.runClaudeFn ?? runClaude;
  const { followupId, practiceId } = params;

  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "followup.read", resourceTable: "tier2.followups", resourceId: followupId },
    async (tx) =>
      (await tx.execute(sql`
        select patient_id, physician_id, visit_id, status, response,
               template_version_id
        from tier2.followups where id = ${followupId}
      `)) as unknown as FollowupRow[],
  );
  if (rows.length === 0) return { ok: false, reason: "gone" };
  const f = rows[0];
  // Only a fresh 'responded' row classifies — a retry that already ran
  // (status closed/escalated) is a no-op.
  if (f.status !== "responded") {
    return { ok: false, reason: "already_classified" };
  }

  let classification: FollowupClass;
  const choice = f.response?.choice;
  const answers = f.response?.answers;
  if (choice && STRUCTURED_MAP[choice]) {
    classification = STRUCTURED_MAP[choice];
  } else {
    // The follow-up form (tier1, non-PHI) gives the model its questions.
    const [ver] = await db1
      .select({ schema: formTemplateVersions.schema })
      .from(formTemplateVersions)
      .where(eq(formTemplateVersions.id, f.template_version_id))
      .limit(1);
    const parsed = ver ? parseFormSchema(ver.schema) : null;
    const schema = parsed?.success ? parsed.data : null;
    if (answers && typeof answers === "object") {
      classification = await classifyFormAnswers(practiceId, schema, answers, runClaudeFn);
    } else {
      const reply = f.response?.freeText ?? "";
      const question = schema?.fields.find((x) => x.type !== "section")?.label ?? "Cum vă simțiți după consultație?";
      classification = reply
        ? await classifyFreeText(practiceId, question, reply, runClaudeFn)
        : "needs_attention"; // empty free text is not "fine"
    }
  }

  const nextStatus = classification === "stable" ? "closed" : "escalated";
  await runWithAuditedSystemContext(
    practiceId,
    { action: "followup.write", resourceTable: "tier2.followups", resourceId: followupId },
    (tx) =>
      tx.execute(sql`
        update tier2.followups
        set classification = ${classification}, status = ${nextStatus}
        where id = ${followupId} and status = 'responded'
      `),
  );

  if (classification === "stable") {
    return { ok: true, classification, taskCreated: false };
  }

  // needs_attention / urgent → a physician task (clinically scoped to the
  // treating physician). detail stays in tier2. urgent is high priority.
  await createSystemTask({
    practiceId,
    assigneeRole: "physician",
    physicianId: f.physician_id,
    patientId: f.patient_id,
    source: classification === "urgent" ? "followup_urgent" : "followup_attention",
    detail: {
      followupId,
      visitId: f.visit_id,
      priority: classification === "urgent" ? "high" : "normal",
      responseKind: choice ? "structured" : answers ? "form" : "free_text",
    },
  });

  // Funnel event (TASK-081): a follow-up needed a human. IDs + class only.
  await trackServer("followup_escalated", {
    practiceId,
    classification,
  });

  return { ok: true, classification, taskCreated: true };
}

export const classifyFollowupResponseFn = inngest.createFunction(
  { id: "classify-followup-response", triggers: [{ event: "followup.responded" }] },
  async ({ event, step }) => {
    const { followupId, practiceId } = event.data as {
      followupId: string;
      practiceId: string;
    };
    return step.run("classify", () =>
      classifyFollowupResponse({ followupId, practiceId }),
    );
  },
);
