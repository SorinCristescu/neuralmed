import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { runClaude } from "@/lib/ai/client";
import {
  buildSummaryUserMessage,
  summaryIsGrounded,
  SUMMARY_SYSTEM,
  type SummaryField,
} from "@/lib/ai/prompts/summary";
import { parseFormSchema, type FormField } from "@/features/forms/schema";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplateVersions, formTemplates, practices } from "@/lib/db/tier1/schema";
import type { PushSender } from "@/features/notifications/server/push";
import { notifyPatient } from "@/features/portal/server/push";

import { inngest } from "./client";

// Plain-language visit summary (TASK-058, FR-024). On note.confirmed:
// Haiku writes a patient-facing summary STRICTLY from the confirmed note's
// fields (the prompt forbids new claims/advice; summaryIsGrounded() drops
// any output whose numbers aren't in the note) and stores it as the portal
// record (tier2.visit_summaries). It is not sent anywhere: the WhatsApp
// delivery went with WhatsApp (ADR-0002), and the patient reads the summary
// in the portal.
//
// Idempotent: one summary per visit (visit_id UNIQUE); a retry that finds a
// stored summary does nothing.

type NoteRow = {
  note_id: string;
  fields: Record<string, unknown>;
  template_version_id: string;
  physician_id: string;
  patient_id: string;
  existing_summary: string | null;
};

// The note's confirmed values, flattened to "label: value" lines in SCHEMA
// order — medication lines and ICD-10 selections spelled out, nothing else
// reaches the model.
export function noteFieldsToSummaryInput(
  schemaFields: FormField[],
  noteFields: Record<string, unknown>,
): SummaryField[] {
  const out: SummaryField[] = [];
  for (const f of schemaFields) {
    if (f.type === "section") continue;
    const value = noteFields[f.key];
    if (value === undefined || value === null || value === "") continue;
    out.push({ label: f.label, value: formatValue(f, value) });
  }
  return out;
}

function formatValue(field: FormField, value: unknown): string {
  if (value === true) return "Da";
  if (value === false) return "Nu";
  if (Array.isArray(value)) {
    return value
      .map((v) => {
        if (v !== null && typeof v === "object") {
          const o = v as Record<string, unknown>;
          if (typeof o.drug === "string") {
            // MedicationLine → "Paracetamol 500mg, 2x/zi, 5 zile"
            return [o.drug, o.dose, o.frequency, o.duration]
              .filter((p): p is string => typeof p === "string" && p !== "")
              .join(", ");
          }
          if (typeof o.code === "string" && typeof o.name === "string") {
            return `${o.name} (${o.code})`; // Icd10Selection
          }
          return JSON.stringify(o);
        }
        const s = String(v);
        return field.options?.find((opt) => opt.value === s)?.label ?? s;
      })
      .join("; ");
  }
  const s = String(value);
  const label = field.options?.find((opt) => opt.value === s)?.label ?? s;
  return field.unit ? `${label} ${field.unit}` : label;
}

export type SummaryResult =
  | { ok: true }
  | { ok: false; reason: "no_note" | "ungrounded" | "empty" };

export async function generateAndStoreSummary(
  params: { visitId: string; practiceId: string; physicianId: string },
  deps: { runClaudeFn?: typeof runClaude; push?: PushSender } = {},
): Promise<SummaryResult> {
  const runClaudeFn = deps.runClaudeFn ?? runClaude;
  const { visitId, practiceId } = params;
  // tier2.notes RLS is physician-scoped — the job reconstructs the treating
  // physician's context (actor audited as "system"), exactly like
  // process-visit-recording.
  const ctx: PracticeContext = {
    practiceId,
    memberId: params.physicianId,
    isAdmin: false,
    clinicalRole: "physician",
  };

  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "note.read", resourceTable: "tier2.notes", resourceId: visitId },
    async (tx) =>
      (await tx.execute(sql`
        select n.id as note_id, n.fields, n.template_version_id,
               n.physician_id, n.patient_id,
               s.summary as existing_summary
        from tier2.visits v
        join tier2.notes n on n.visit_id = v.id
        left join tier2.visit_summaries s on s.visit_id = v.id
        where v.id = ${visitId}
        limit 1
      `)) as unknown as NoteRow[],
  );
  if (rows.length === 0) return { ok: false, reason: "no_note" };
  const note = rows[0];
  if (note.existing_summary) return { ok: true }; // a retry: already stored

  // Schema (tier1, non-PHI) for labels + order, practice-scoped.
  const [ver] = await db1
    .select({ schema: formTemplateVersions.schema })
    .from(formTemplateVersions)
    .innerJoin(
      formTemplates,
      eq(formTemplates.id, formTemplateVersions.templateId),
    )
    .where(
      and(
        eq(formTemplateVersions.id, note.template_version_id),
        eq(formTemplates.practiceId, practiceId),
      ),
    )
    .limit(1);
  const parsed = ver ? parseFormSchema(ver.schema) : null;
  if (!parsed?.success) return { ok: false, reason: "no_note" };

  const input = noteFieldsToSummaryInput(parsed.data.fields, note.fields);
  if (input.length === 0) return { ok: false, reason: "empty" };

  // The note derives from the redacted transcript + physician-confirmed
  // values — downstream of the redaction gate, so 'tier2_redacted'. No
  // patient identity accompanies the fields.
  const generate = async () => {
    const response = await runClaudeFn({
      task: "summary",
      source: "tier2_redacted",
      practiceId,
      system: SUMMARY_SYSTEM,
      messages: [{ role: "user", content: buildSummaryUserMessage(input) }],
      maxTokens: 600,
    });
    return response.content
      .flatMap((b) => (b.type === "text" ? [b.text] : []))
      .join("")
      .trim();
  };

  let summary = await generate();
  if (summary && !summaryIsGrounded(summary, input)) {
    summary = await generate(); // one retry — models rarely fail twice
  }
  if (!summary) return { ok: false, reason: "empty" };
  if (!summaryIsGrounded(summary, input)) {
    // FR-024 hard line: never store content the note doesn't support.
    console.error(`[summary] visit ${visitId}: ungrounded output twice — not stored`);
    return { ok: false, reason: "ungrounded" };
  }

  await runWithAuditedPracticeContext(
    ctx,
    {
      action: "visit_summary.write",
      resourceTable: "tier2.visit_summaries",
      resourceId: visitId,
      patientId: note.patient_id,
    },
    (tx) =>
      tx.execute(sql`
        insert into tier2.visit_summaries
          (visit_id, note_id, practice_id, physician_id, patient_id, summary)
        values (${visitId}, ${note.note_id}, ${practiceId},
                ${note.physician_id}, ${note.patient_id}, ${summary})
        on conflict (visit_id) do nothing
      `),
  );

  // The visit is now readable in the portal (#89): a push to the accounts
  // that see the Pacient. Content-minimal: the cabinet, never the visit.
  const [practice] = await db1.select({ name: practices.name }).from(practices).where(eq(practices.id, practiceId));
  await notifyPatient(
    {
      practiceId,
      patientId: note.patient_id,
      payload: {
        title: "Document nou",
        body: `${practice?.name ?? "Cabinetul"}: aveți un document nou în portal.`,
        url: `/portal/persoana/${note.patient_id}?parte=fisa`,
        tag: `vizita-${visitId}`,
      },
    },
    deps.push,
  );

  return { ok: true };
}

export const generateVisitSummary = inngest.createFunction(
  { id: "generate-visit-summary", triggers: [{ event: "note.confirmed" }] },
  async ({ event, step }) => {
    const { visitId, practiceId, physicianId } = event.data as {
      visitId: string;
      practiceId: string;
      physicianId: string;
    };
    const result = await step.run("generate-and-store", () =>
      generateAndStoreSummary({ visitId, practiceId, physicianId }),
    );
    return result;
  },
);
