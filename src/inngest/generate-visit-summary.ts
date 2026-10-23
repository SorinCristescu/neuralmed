import { readMessageSubject } from "@/features/patients/server/messageSubject";
import { and, eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { runClaude } from "@/lib/ai/client";
import {
  buildSummaryUserMessage,
  summaryIsGrounded,
  SUMMARY_SYSTEM,
  type SummaryField,
} from "@/lib/ai/prompts/summary";
import {
  sendPracticeWhatsApp,
  type OutboundTransport,
} from "@/features/reception/server/messages";
import { toE164 } from "@/lib/phone";
import { parseFormSchema, type FormField } from "@/features/forms/schema";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  formTemplateVersions,
  formTemplates,
} from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// Plain-language visit summary (TASK-058, FR-024). On note.confirmed:
// Haiku writes a patient-facing summary STRICTLY from the confirmed note's
// fields (the prompt forbids new claims/advice; summaryIsGrounded() drops
// any output whose numbers aren't in the note), stores it as the portal
// record (tier2.visit_summaries), and delivers it via the practice's
// WhatsApp number — best-effort: a missing phone or number leaves the
// summary portal-only, never blocks it.
//
// Idempotent: one summary per visit (visit_id UNIQUE); a retry that finds a
// stored summary skips generation and only finishes the delivery.

type NoteRow = {
  note_id: string;
  fields: Record<string, unknown>;
  template_version_id: string;
  physician_id: string;
  patient_id: string;
  phone: string | null;
  summary_id: string | null;
  existing_summary: string | null;
  sent_at: string | null;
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
  | { ok: true; delivered: boolean }
  | { ok: false; reason: "no_note" | "ungrounded" | "empty" };

export async function generateAndDeliverSummary(
  params: { visitId: string; practiceId: string; physicianId: string },
  deps: {
    runClaudeFn?: typeof runClaude;
    transport?: OutboundTransport;
  } = {},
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
               n.physician_id, n.patient_id, p.phone,
               s.id as summary_id, s.summary as existing_summary, s.sent_at
        from tier2.visits v
        join tier2.notes n on n.visit_id = v.id
        join tier2.patients p on p.id = n.patient_id
        left join tier2.visit_summaries s on s.visit_id = v.id
        where v.id = ${visitId}
        limit 1
      `)) as unknown as NoteRow[],
  );
  if (rows.length === 0) return { ok: false, reason: "no_note" };
  const note = rows[0];
  if (note.sent_at) return { ok: true, delivered: true }; // retry after full success

  let summary = note.existing_summary;

  if (!summary) {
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

    summary = await generate();
    if (summary && !summaryIsGrounded(summary, input)) {
      summary = await generate(); // one retry — models rarely fail twice
    }
    if (!summary) return { ok: false, reason: "empty" };
    if (!summaryIsGrounded(summary, input)) {
      // FR-024 hard line: never deliver content the note doesn't support.
      console.error(
        `[summary] visit ${visitId}: ungrounded output twice — not stored, not delivered`,
      );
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
  }

  // Delivery — best-effort; the portal record above is the durable outcome.
  const [practice] = await db1
    // WhatsApp sender, never the voice number — a voice number as From is
    // Twilio error 63007 on every send (same fix as send-reminders).
    .select({ receptionPhone: cabinetTelephony.whatsappSenderId })
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, practiceId))
    .limit(1);
  const phone = note.phone ? toE164(note.phone) : null;
  if (!practice?.receptionPhone || !phone) return { ok: true, delivered: false };

  // A minor (spec #1, D10): the Aparținător reads it, so it names the child.
  const forChild = (await readMessageSubject(practiceId, note.patient_id).catch(() => null))?.child ?? null;
  const body =
    `Rezumatul consultației ${forChild ? `pentru ${forChild}` : "dumneavoastră"}:\n\n${summary}\n\n` +
    `Acest rezumat reia nota medicului și nu conține recomandări noi. ` +
    `Pentru orice întrebare, contactați cabinetul.`;
  let delivered = false;
  try {
    delivered = await sendPracticeWhatsApp(
      {
        practiceId,
        fromNumber: practice.receptionPhone,
        patientPhone: phone,
        body,
      },
      deps.transport,
    );
  } catch (err) {
    console.error(
      `[summary] visit ${visitId}: WhatsApp delivery failed — summary stays portal-only:`,
      err instanceof Error ? err.message : err,
    );
  }
  if (delivered) {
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
          update tier2.visit_summaries set sent_at = now()
          where visit_id = ${visitId} and sent_at is null
        `),
    );
  }
  return { ok: true, delivered };
}

export const generateVisitSummary = inngest.createFunction(
  { id: "generate-visit-summary", triggers: [{ event: "note.confirmed" }] },
  async ({ event, step }) => {
    const { visitId, practiceId, physicianId } = event.data as {
      visitId: string;
      practiceId: string;
      physicianId: string;
    };
    const result = await step.run("generate-and-deliver", () =>
      generateAndDeliverSummary({ visitId, practiceId, physicianId }),
    );
    return result;
  },
);
