import { inArray, sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { icd10Codes } from "@/lib/db/tier1/schema";
import type { FormField, FormSchema } from "@/features/forms/schema";
import { buildFormValuesSchema } from "@/features/forms/values";
import { isCodedField } from "@/features/scribe/coded-fields";
import { lookupMedicine } from "@/features/medicines/server/resolve";
import type { Icd10Selection, MedicationLine } from "@/lib/ai/extraction/extract";
import {
  loadSchema,
  failure,
  validateMedicationLine,
} from "@/features/scribe/server/review";
import {
  completeVisitAppointment,
  type CaptureFailure,
} from "@/features/scribe/server/capture";
import {
  recordPrescribedMedicines,
  writeCodedRecord,
} from "@/features/scribe/server/confirm";

// Manual note fallback (TASK-044, PRD § API — scribe.manualNote, FR-015). The
// escape hatch when the AI path can't run (mic failure, unusable audio,
// offline capture): the physician fills the SAME practice schema by hand
// (rendered by the shared FormRenderer) and it becomes an immutable
// tier2.notes row — no AI, no draft, no per-line safety UI (manual entry is
// plain fields; the AI-review safety gates don't apply here).
//
// Values are validated with the schema's OWN values validator
// (buildFormValuesSchema) — the same one the renderer resolves against — so
// the server never trusts the client to have enforced required/typed fields.
//
// Coded fields are the exception: icd10 and medication fields arrive as
// structured values from the nomenclature pickers ({code}[] and
// MedicationLine[]), are validated here against tier1 exactly like the AI
// review does, and are written to visit_diagnosis / prescription lines through
// the same writeCodedRecord the AI confirmation uses.

type CodedValues = {
  noteFields: Record<string, unknown>;
  icd10Selections: Icd10Selection[];
  lines: MedicationLine[];
};

// Validate the picker values: codes must exist in the ICD-10 nomenclature
// (stored with their official labels, never client text) and every medicine
// line must be well-formed, with any CIM code bound to a real, active medicine.
export async function validateCodedFields(
  fields: FormField[],
  values: Record<string, unknown>,
): Promise<CodedValues | { error: string }> {
  const out: CodedValues = { noteFields: {}, icd10Selections: [], lines: [] };
  for (const field of fields) {
    const raw = values[field.key];
    const list = Array.isArray(raw) ? raw : raw === undefined || raw === "" ? [] : null;
    if (list === null) {
      return { error: `Câmpul „${field.label}”: alegeți din nomenclator.` };
    }
    if (field.required && list.length === 0) {
      return { error: `Câmpul „${field.label}” este obligatoriu.` };
    }
    if (list.length === 0) continue;

    if (field.safetyType === "icd10") {
      const codes = [
        ...new Set(
          list.map((v) =>
            v && typeof v === "object" && typeof (v as { code?: unknown }).code === "string"
              ? (v as { code: string }).code
              : "",
          ),
        ),
      ];
      if (codes.some((c) => c === "") || codes.length > 20) {
        return { error: `Câmpul „${field.label}”: între 1 și 20 de coduri ICD-10.` };
      }
      const found = await db1
        .select({ code: icd10Codes.code, labelRo: icd10Codes.labelRo })
        .from(icd10Codes)
        .where(inArray(icd10Codes.code, codes));
      const byCode = new Map(found.map((r) => [r.code, r.labelRo]));
      const missing = codes.filter((c) => !byCode.has(c));
      if (missing.length > 0) {
        return { error: `Coduri inexistente în nomenclator: ${missing.join(", ")}.` };
      }
      const selection = codes.map((code) => ({ code, name: byCode.get(code)! }));
      out.noteFields[field.key] = selection;
      for (const s of selection) {
        if (!out.icd10Selections.some((x) => x.code === s.code)) {
          out.icd10Selections.push(s);
        }
      }
    } else {
      if (list.length > 30) {
        return { error: `Câmpul „${field.label}”: cel mult 30 de medicamente.` };
      }
      const lines: MedicationLine[] = [];
      for (const item of list) {
        const validated = validateMedicationLine(item);
        if (!validated.ok) return { error: validated.message };
        let line = validated.line;
        if (line.cimCode) {
          const med = await lookupMedicine(line.cimCode);
          if (!med) return { error: "Medicamentul selectat nu există în nomenclator." };
          line = { ...line, drug: med.commercialName };
        }
        lines.push(line);
      }
      out.noteFields[field.key] = lines;
      out.lines.push(...lines);
    }
  }
  return out;
}

// Drop the renderer's empty sentinels ("" / []) so the note carries only
// filled fields (a manual note legitimately leaves optional fields blank).
function nonEmptyFields(
  values: Record<string, unknown>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    if (value === "" || value === null || value === undefined) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
}

export type ManualForm = {
  schema: FormSchema;
  // A note already exists (AI-confirmed or manually saved) → show it read-only
  // instead of the blank form; the manual path never overwrites a note.
  note: { fields: Record<string, unknown> } | null;
};

// Loads the schema for the manual editor and any note already on the visit
// (the manual path is reachable from ANY visit state, FR-015).
export async function getManualFormForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<{ ok: true; data: ManualForm } | { ok: false; error: CaptureFailure }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits", resourceId: params.visitId },
    async (tx) =>
      (await tx.execute(sql`
        select v.note_template_version_id, n.fields as note_fields
        from tier2.visits v
        left join tier2.notes n on n.visit_id = v.id
        where v.id = ${params.visitId} and v.physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        note_template_version_id: string;
        note_fields: Record<string, unknown> | null;
      }[],
  );
  if (rows.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }
  const schema = await loadSchema(rows[0].note_template_version_id);
  if (!schema) {
    return failure("VALIDATION", "Schema formularului nu a putut fi încărcată.");
  }
  return {
    ok: true,
    data: {
      schema,
      note: rows[0].note_fields ? { fields: rows[0].note_fields } : null,
    },
  };
}

export async function manualNoteForContext(
  ctx: PracticeContext,
  params: { visitId: string; fields: Record<string, unknown> },
): Promise<{ ok: true; noteId: string } | { ok: false; error: CaptureFailure }> {
  // Audited read: the visit must be OURS; load its schema for validation.
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits", resourceId: params.visitId },
    async (tx) =>
      (await tx.execute(sql`
        select patient_id, note_template_version_id, status
        from tier2.visits
        where id = ${params.visitId} and physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        patient_id: string;
        note_template_version_id: string;
        status: string;
      }[],
  );
  if (rows.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }
  const { patient_id: patientId, note_template_version_id: templateVersionId } =
    rows[0];

  const schema = await loadSchema(templateVersionId);
  if (!schema) {
    return failure("VALIDATION", "Schema formularului nu a putut fi încărcată.");
  }

  // Plain fields: the schema's own values contract, minus the coded fields,
  // which carry structured picker values and are validated against tier1.
  const codedFields = schema.fields.filter(isCodedField);
  const plainSchema: FormSchema = {
    ...schema,
    fields: schema.fields.filter((f) => !isCodedField(f)),
  };
  const plainInput = Object.fromEntries(
    Object.entries(params.fields).filter(
      ([key]) => !codedFields.some((f) => f.key === key),
    ),
  );
  const parsed = buildFormValuesSchema(plainSchema).safeParse(plainInput);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path.join(".") ?? "";
    return failure(
      "VALIDATION",
      where ? `Câmpul „${where}”: ${first.message}` : "Date invalide în formular.",
    );
  }
  const coded = await validateCodedFields(codedFields, params.fields);
  if ("error" in coded) return failure("VALIDATION", coded.error);
  const noteFields = { ...nonEmptyFields(parsed.data), ...coded.noteFields };
  const icd10List = coded.icd10Selections.map((s) => s.code);

  const written = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note.confirm",
      resourceTable: "tier2.notes",
      resourceId: params.visitId,
      patientId,
    },
    async (tx) => {
      const vrows = (await tx.execute(sql`
        select status, appointment_id,
               coalesce(started_at, created_at) as visit_at
        from tier2.visits
        where id = ${params.visitId} and physician_id = ${ctx.memberId}
        for update
      `)) as unknown as {
        status: string;
        appointment_id: string | null;
        visit_at: Date;
      }[];
      // An aborted capture was discarded on purpose — documenting it would
      // resurrect a visit the physician threw away. Start a new one instead.
      if (vrows.length === 0 || vrows[0].status === "aborted") {
        return { gone: true as const };
      }

      // A draft in review is the AI path succeeding — a manual note here would
      // orphan the reviewed draft. Reject; the physician reviews (or rejects)
      // the draft instead.
      if (vrows[0].status === "draft_ready") {
        return { draftInReview: true as const };
      }
      // A visit gets exactly one note; if a note already landed (AI-confirmed
      // or manual), this is a correction (amendment), not a manual note.
      const existing = (await tx.execute(sql`
        select id from tier2.notes where visit_id = ${params.visitId}
      `)) as unknown as { id: string }[];
      if (existing.length > 0) return { conflict: true as const };

      const icd10Array =
        icd10List.length === 0
          ? sql`'{}'::text[]`
          : sql`ARRAY[${sql.join(
              icd10List.map((c) => sql`${c}`),
              sql`, `,
            )}]::text[]`;
      const noteRows = (await tx.execute(sql`
        insert into tier2.notes
          (visit_id, practice_id, physician_id, patient_id,
           template_version_id, fields, icd10_codes, confirmed_by)
        values
          (${params.visitId}, ${ctx.practiceId}, ${ctx.memberId}, ${patientId},
           ${templateVersionId}, ${JSON.stringify(noteFields)}::jsonb,
           ${icd10Array}, ${ctx.memberId})
        returning id
      `)) as unknown as { id: string }[];
      const noteId = noteRows[0].id;

      const confirmedAt = new Date().toISOString();
      await writeCodedRecord(tx, {
        ctx,
        noteId,
        visitId: params.visitId,
        patientId,
        visitDate: new Date(vrows[0].visit_at).toISOString().slice(0, 10),
        confirmedAt,
        icd10Selections: coded.icd10Selections,
        prescriptionLines: coded.lines.map((l) => ({ ...l, confirmedAt })),
      });

      // Saving the note IS the end of a manual consultation.
      await tx.execute(sql`
        update tier2.visits
        set status = 'manual', processing_error = null,
            ended_at = coalesce(ended_at, now())
        where id = ${params.visitId}
      `);

      return { noteId, appointmentId: vrows[0].appointment_id };
    },
  );

  if ("gone" in written) return failure("GONE", "Vizita nu mai există.");
  if ("draftInReview" in written) {
    return failure(
      "CONFLICT",
      "Vizita are o schiță AI de revizuit — folosiți revizuirea, nu nota manuală.",
    );
  }
  if ("conflict" in written) {
    return failure("CONFLICT", "Vizita are deja o notă — folosiți o corecție.");
  }
  await completeVisitAppointment(ctx.practiceId, written.appointmentId);
  await recordPrescribedMedicines(
    ctx,
    coded.lines
      .map((l) => l.cimCode)
      .filter((c): c is string => typeof c === "string" && c !== ""),
  );
  return { ok: true, noteId: written.noteId };
}
