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
import {
  sendPracticeWhatsApp,
  type OutboundTransport,
} from "@/features/reception/server/messages";
import { EMERGENCY_RESPONSE_RO } from "@/features/reception/triage";
import { createSystemTask } from "@/features/tasks/server/tasks";
import { toRoE164 } from "@/features/schedule/server/appointments";
import { parseFormSchema } from "@/features/forms/schema";
import { trackServer } from "@/lib/analytics-server";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// Follow-up response classification (TASK-062, FR-023). Consumes
// `followup.responded`. A STRUCTURED quick-reply maps deterministically
// (well → stable, needs_help → needs_attention); FREE TEXT goes to Haiku's
// 3-way triage where ANYTHING ambiguous resolves to needs_attention (never
// stable). Then:
//   stable          → log only, status 'closed'. No task.
//   needs_attention → physician task (source followup_attention),
//                     status 'escalated'.
//   urgent          → deterministic 112 template to the patient + HIGH
//                     priority physician task (source followup_urgent),
//                     status 'escalated'.
// The physician notification is the in-app task (content-full, tier2); the
// only off-platform message is the fixed 112 template (no PHI). Web push is
// TASK-063.

type FollowupRow = {
  patient_id: string;
  physician_id: string;
  visit_id: string;
  status: string;
  response: { choice?: string; freeText?: string } | null;
  template_version_id: string;
};

const STRUCTURED_MAP: Record<string, FollowupClass> = {
  well: "stable",
  needs_help: "needs_attention",
};

export type ClassifyResult =
  | { ok: true; classification: FollowupClass; taskCreated: boolean; emergencySent: boolean }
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

export async function classifyFollowupResponse(
  params: { followupId: string; practiceId: string },
  deps: { runClaudeFn?: typeof runClaude; transport?: OutboundTransport } = {},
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
  if (choice && STRUCTURED_MAP[choice]) {
    classification = STRUCTURED_MAP[choice];
  } else {
    const reply = f.response?.freeText ?? "";
    // The follow-up question (tier1, non-PHI) gives the model context.
    const [ver] = await db1
      .select({ schema: formTemplateVersions.schema })
      .from(formTemplateVersions)
      .where(eq(formTemplateVersions.id, f.template_version_id))
      .limit(1);
    const parsed = ver ? parseFormSchema(ver.schema) : null;
    const question =
      (parsed?.success
        ? parsed.data.fields.find((x) => x.type !== "section")?.label
        : undefined) ?? "Cum vă simțiți după consultație?";
    classification = reply
      ? await classifyFreeText(practiceId, question, reply, runClaudeFn)
      : "needs_attention"; // empty free text is not "fine"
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
    return { ok: true, classification, taskCreated: false, emergencySent: false };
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
      responseKind: choice ? "structured" : "free_text",
    },
  });

  // Funnel event (TASK-081): a follow-up needed a human. IDs + class only.
  await trackServer("followup_escalated", {
    practiceId,
    classification,
  });

  let emergencySent = false;
  if (classification === "urgent") {
    // Deterministic 112 template to the patient — never model-generated, no
    // PHI. Best-effort; the physician task is the durable escalation.
    const [practice] = await db1
      .select({ receptionPhone: cabinetTelephony.twilioNumber })
      .from(cabinetTelephony)
      .where(eq(cabinetTelephony.practiceId, practiceId))
      .limit(1);
    const phone = await runWithAuditedSystemContext(
      practiceId,
      { action: "patient.read", resourceTable: "tier2.patients", patientId: f.patient_id },
      async (tx) =>
        (
          (await tx.execute(sql`
            select phone from tier2.patients where id = ${f.patient_id}
          `)) as unknown as { phone: string | null }[]
        )[0]?.phone ?? null,
    );
    const e164 = phone ? toRoE164(phone) : null;
    if (practice?.receptionPhone && e164) {
      try {
        emergencySent = await sendPracticeWhatsApp(
          {
            practiceId,
            fromNumber: practice.receptionPhone,
            patientPhone: e164,
            body: EMERGENCY_RESPONSE_RO,
          },
          deps.transport,
        );
      } catch (err) {
        console.error(
          `[followups] urgent 112 template failed for ${followupId}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  return { ok: true, classification, taskCreated: true, emergencySent };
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
