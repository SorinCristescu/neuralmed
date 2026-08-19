import { eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, type Tier2Tx } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplateVersions, icd10Codes } from "@/lib/db/tier1/schema";
import { checkFieldAction } from "@/features/scribe/review-gate";
import {
  readNoteField,
  readNoteFields,
  writeNoteField,
} from "@/features/scribe/server/note-fields";
import {
  parseFormSchema,
  type FormField,
  type FormSchema,
} from "@/features/forms/schema";
import {
  DECIMAL_PATTERN,
  ISO_DATE_PATTERN,
  type ExtractedField,
  type Icd10Selection,
  type MedicationLine,
} from "@/lib/ai/extraction/extract";
import type { CaptureFailure } from "@/features/scribe/server/capture";
import { lookupMedicine } from "@/features/medicines/server/resolve";

// Review surface core (TASK-040, PRD § UI/UX Visit — Capture & Review,
// review mode). Context-explicit like capture.ts; actions.ts wraps with
// Clerk + Zod.
//
// Confirmation model (FR-009/FR-014): note_drafts.fields[key] carries
//   status: pending → confirmed | rejected | edited (any state can move)
//   value:  the CURRENT value (AI's until edited)
//   aiValue: the ORIGINAL AI value, frozen on first edit — TASK-042
//            computes the per-field edit distance from it.
// Every keypress persists via reviewFieldForContext — browser-close-safe.

export type ReviewFieldStatus = ExtractedField["status"];

export type ReviewFieldEntry = ExtractedField & {
  aiValue?: ExtractedField["value"];
  // Medication fields only (FR-012): one status per line, same order as
  // value. The field-level status is DERIVED from these — there is no bulk
  // confirm.
  lineStatuses?: ReviewFieldStatus[];
};

export type ReviewView = {
  visit: {
    id: string;
    patientId: string;
    patientName: string;
    status: string;
    processingError: string | null;
  };
  schema: FormSchema;
  redactedText: string;
  draft: {
    id: string;
    fields: Record<string, ReviewFieldEntry>;
  };
};

export const failure = (
  code: CaptureFailure["code"],
  message: string,
): { ok: false; error: CaptureFailure } => ({ ok: false, error: { code, message } });

const DRAFT_FROZEN = "Nota a fost confirmată — schița nu mai poate fi modificată.";

// Tagged outcome of a per-field/line write closure, so callers narrow cleanly
// (null = row/field gone → GONE).
type WriteOutcome =
  | { ok: true; entry: ReviewFieldEntry }
  | { ok: false; code: CaptureFailure["code"]; message: string }
  | null;

const written = (entry: ReviewFieldEntry): WriteOutcome => ({ ok: true, entry });
const blocked = (message: string): WriteOutcome => ({
  ok: false,
  code: "VALIDATION",
  message,
});
const draftFrozen = (): WriteOutcome => ({
  ok: false,
  code: "CONFLICT",
  message: DRAFT_FROZEN,
});

function finishWrite(
  outcome: WriteOutcome,
  goneMessage: string,
): { ok: true; entry: ReviewFieldEntry } | { ok: false; error: CaptureFailure } {
  if (!outcome) return failure("GONE", goneMessage);
  if (!outcome.ok) return failure(outcome.code, outcome.message);
  return { ok: true, entry: outcome.entry };
}

// True once the visit has left review (confirmed). Read WITHOUT a lock so the
// per-field write path takes only the note_drafts row lock — that single lock
// serializes it against confirmNote (which also locks note_drafts before it
// reads the fields and flips the status), with no lock-ordering deadlock.
async function visitLeftReview(
  tx: Tier2Tx,
  visitId: string,
): Promise<boolean> {
  const rows = (await tx.execute(sql`
    select status from tier2.visits where id = ${visitId}
  `)) as unknown as { status: string }[];
  return rows.length === 0 || rows[0].status !== "draft_ready";
}

export async function loadSchema(
  versionId: string,
): Promise<FormSchema | null> {
  const row = await db1.query.formTemplateVersions.findFirst({
    where: eq(formTemplateVersions.id, versionId),
  });
  const parsed = row ? parseFormSchema(row.schema) : null;
  return parsed?.success ? parsed.data : null;
}

export async function getReviewForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<{ ok: true; data: ReviewView } | { ok: false; error: CaptureFailure }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note_draft.read",
      resourceTable: "tier2.note_drafts",
      resourceId: params.visitId,
    },
    async (tx) => {
      const base = (await tx.execute(sql`
        select v.id, v.patient_id, p.full_name, v.status, v.processing_error,
               v.note_template_version_id,
               d.id as draft_id,
               t.redacted_text
        from tier2.visits v
        join tier2.patients p on p.id = v.patient_id
        left join tier2.note_drafts d on d.visit_id = v.id
        left join tier2.transcripts t on t.visit_id = v.id
        where v.id = ${params.visitId} and v.physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        id: string;
        patient_id: string;
        full_name: string;
        status: string;
        processing_error: string | null;
        note_template_version_id: string;
        draft_id: string | null;
        redacted_text: string | null;
      }[];
      if (base.length === 0) return [];
      // Field values come from tier2.visit_note_field (W4-c); note_drafts is
      // now only the anchor row (id, edit-distance, and the lock).
      const fields = await readNoteFields(tx, params.visitId);
      return [{ ...base[0], draft_fields: fields }];
    },
  );
  if (rows.length === 0) {
    return failure("GONE", "Vizita nu există sau nu vă aparține.");
  }
  const v = rows[0];
  if (!v.draft_id || !v.draft_fields) {
    return failure("VALIDATION", "Vizita nu are încă o schiță de revizuit.");
  }

  const schema = await loadSchema(v.note_template_version_id);
  if (!schema) {
    return failure(
      "VALIDATION",
      "Schema formularului nu a putut fi încărcată.",
    );
  }

  return {
    ok: true,
    data: {
      visit: {
        id: v.id,
        patientId: v.patient_id,
        patientName: v.full_name,
        status: v.status,
        processingError: v.processing_error,
      },
      schema,
      redactedText: v.redacted_text ?? "",
      draft: { id: v.draft_id, fields: v.draft_fields },
    },
  };
}

// ---------------------------------------------------------------------------
// per-field review actions
// ---------------------------------------------------------------------------

// Value validation for physician EDITS, per field type. Deliberately mirrors
// the extraction sanitizer's shapes (values.ts contract) — the review UI
// must not be able to persist a value the note renderer cannot show.
export function validateEditValue(
  field: FormField,
  value: unknown,
): { ok: true; value: ExtractedField["value"] } | { ok: false; message: string } {
  const invalid = (message: string) => ({ ok: false as const, message });
  if (value === null) return { ok: true, value: null };

  // Safety-typed fields have dedicated components with their own actions
  // (TASK-041); the generic edit path refuses them. Same shared predicate the
  // buttons use, so a field can never be editable in the UI and refused here.
  const editGuard = checkFieldAction(field, value, "edit");
  if (editGuard.blocked) return invalid(editGuard.message);

  switch (field.type) {
    case "text":
    case "textarea": {
      if (typeof value !== "string" || value.length > 10_000) {
        return invalid("Text invalid.");
      }
      const trimmed = value.trim();
      return { ok: true, value: trimmed === "" ? null : trimmed };
    }
    case "number": {
      if (typeof value !== "string" || !DECIMAL_PATTERN.test(value.trim())) {
        return invalid("Introduceți un număr.");
      }
      return { ok: true, value: value.trim() };
    }
    case "date": {
      if (typeof value !== "string" || !ISO_DATE_PATTERN.test(value.trim())) {
        return invalid("Data trebuie să fie în formatul AAAA-LL-ZZ.");
      }
      return { ok: true, value: value.trim() };
    }
    case "checkbox": {
      if (typeof value !== "boolean") return invalid("Valoare invalidă.");
      return { ok: true, value };
    }
    case "select":
    case "scale": {
      const allowed = new Set((field.options ?? []).map((o) => o.value));
      if (typeof value !== "string" || !allowed.has(value)) {
        return invalid("Alegeți o opțiune din listă.");
      }
      return { ok: true, value };
    }
    case "multiselect": {
      const allowed = new Set((field.options ?? []).map((o) => o.value));
      if (
        !Array.isArray(value) ||
        value.some((v) => typeof v !== "string" || !allowed.has(v))
      ) {
        return invalid("Alegeți opțiuni din listă.");
      }
      return { ok: true, value: value.length > 0 ? (value as string[]) : null };
    }
    default:
      return invalid("Câmpul nu se poate edita.");
  }
}

export type ReviewFieldAction =
  | { kind: "confirm" }
  | { kind: "reject" }
  | { kind: "edit"; value: unknown };

export async function reviewFieldForContext(
  ctx: PracticeContext,
  params: { visitId: string; fieldKey: string; action: ReviewFieldAction },
): Promise<
  | { ok: true; entry: ReviewFieldEntry }
  | { ok: false; error: CaptureFailure }
> {
  // Field must exist in the visit's schema; edits validate against it.
  const gate = await requireDraftInReview(ctx, params.visitId);
  if ("error" in gate) return { ok: false, error: gate.error };
  const field = gate.schema.fields.find((f) => f.key === params.fieldKey);
  if (!field || field.type === "section") {
    return failure("VALIDATION", "Câmp necunoscut.");
  }

  let editValue: ExtractedField["value"] = null;
  if (params.action.kind === "edit") {
    const validated = validateEditValue(field, params.action.value);
    if (!validated.ok) return failure("VALIDATION", validated.message);
    editValue = validated.value;
  }

  const updated = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note_draft.write",
      resourceTable: "tier2.note_drafts",
      resourceId: params.visitId,
    },
    async (tx) => {
      // Row lock: concurrent per-field actions serialize; last write per
      // field wins (PRD two-device edge, P2).
      // The lock stays on note_drafts even though the FIELD DATA now lives in
      // tier2.visit_note_field (W4-c): one anchor row keeps the serialization
      // documented above, instead of trading it for per-field locks nobody
      // reasoned about.
      const rows = (await tx.execute(sql`
        select visit_id from tier2.note_drafts
        where visit_id = ${params.visitId}
        for update
      `)) as unknown as { visit_id: string }[];
      if (rows.length === 0) return null;
      // Once the note is signed the draft is frozen — re-check under the draft
      // lock so an edit can't land after confirmation (the note is immutable).
      if (await visitLeftReview(tx, params.visitId)) {
        return draftFrozen();
      }
      const entry = await readNoteField(tx, params.visitId, params.fieldKey);
      if (!entry) return null;

      const next: ReviewFieldEntry = { ...entry };
      if (params.action.kind === "confirm") {
        // FR-012 / FR-013, from the single shared predicate (audit R-2). This
        // remains the AUTHORITATIVE check — the client calls the same function
        // only to avoid a pointless round-trip and show the same sentence.
        const guard = checkFieldAction(field, entry.value, "confirm");
        if (guard.blocked) return blocked(guard.message);
        next.status = "confirmed";
      } else if (params.action.kind === "reject") {
        const guard = checkFieldAction(field, entry.value, "reject");
        if (guard.blocked) return blocked(guard.message);
        next.status = "rejected";
      } else {
        // Freeze the AI's original exactly once (FR-014 edit distance).
        if (next.aiValue === undefined) next.aiValue = entry.value;
        next.value = editValue;
        next.status = "edited";
      }

      await writeNoteField(tx, {
        visitId: params.visitId,
        fieldKey: params.fieldKey,
        fieldType: field.type,
        entry: next,
        confirmedBy: ctx.memberId,
      });
      return written(next);
    },
  );
  return finishWrite(updated, "Schița sau câmpul nu mai există.");
}

// ---------------------------------------------------------------------------
// medication — per-line review (TASK-041, FR-012). No bulk action exists:
// each line moves through pending → confirmed | edited | rejected on its
// own, and the FIELD status is derived from the lines.
// ---------------------------------------------------------------------------

export type MedicationLineAction =
  | { kind: "confirm" }
  | { kind: "reject" }
  | { kind: "edit"; line: MedicationLine }
  | { kind: "add"; line: MedicationLine };

export function validateMedicationLine(
  input: unknown,
): { ok: true; line: MedicationLine } | { ok: false; message: string } {
  const raw = input as Partial<MedicationLine> | null;
  const optional = (v: unknown): string | null =>
    typeof v === "string" && v.trim() !== "" && v.trim().length <= 120
      ? v.trim()
      : null;
  if (
    !raw ||
    typeof raw.drug !== "string" ||
    raw.drug.trim() === "" ||
    raw.drug.trim().length > 200
  ) {
    return { ok: false, message: "Denumirea medicamentului este obligatorie." };
  }
  // cimCode binds the line to the nomenclator (§6). Structural validation
  // only preserves it; EXISTENCE is checked against tier1.medicines in the
  // async review/confirm paths (a client cannot fabricate a real CIM).
  const cimCode =
    typeof raw.cimCode === "string" && raw.cimCode.trim() !== ""
      ? raw.cimCode.trim()
      : null;
  return {
    ok: true,
    line: {
      drug: raw.drug.trim(),
      dose: optional(raw.dose),
      frequency: optional(raw.frequency),
      duration: optional(raw.duration),
      cimCode,
    },
  };
}

function deriveMedicationStatus(
  lineStatuses: ReviewFieldStatus[],
): ReviewFieldStatus {
  if (lineStatuses.length === 0) return "pending";
  if (lineStatuses.some((s) => s === "pending")) return "pending";
  if (lineStatuses.every((s) => s === "rejected")) return "rejected";
  if (lineStatuses.some((s) => s === "edited")) return "edited";
  return "confirmed";
}

export async function reviewMedicationLineForContext(
  ctx: PracticeContext,
  params: {
    visitId: string;
    fieldKey: string;
    lineIndex: number;
    action: MedicationLineAction;
  },
): Promise<
  | { ok: true; entry: ReviewFieldEntry }
  | { ok: false; error: CaptureFailure }
> {
  const gate = await requireDraftInReview(ctx, params.visitId);
  if ("error" in gate) return { ok: false, error: gate.error };
  const field = gate.schema.fields.find((f) => f.key === params.fieldKey);
  if (!field || field.safetyType !== "medication") {
    return failure("VALIDATION", "Câmpul nu este de tip medicație.");
  }

  let actionLine: MedicationLine | null = null;
  if (params.action.kind === "edit" || params.action.kind === "add") {
    const validated = validateMedicationLine(params.action.line);
    if (!validated.ok) return failure("VALIDATION", validated.message);
    actionLine = validated.line;
    // §6: a nomenclator-bound line must reference a medicine that actually
    // exists — the client cannot invent a CIM. Canonicalise the drug name
    // from tier1.medicines so the stored line never trusts client text.
    if (actionLine.cimCode) {
      const found = await lookupMedicine(actionLine.cimCode);
      if (!found) {
        return failure(
          "VALIDATION",
          "Medicamentul selectat nu există în nomenclator.",
        );
      }
      actionLine = { ...actionLine, drug: found.commercialName };
    }
  }
  const { action } = params;

  const updated = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note_draft.write",
      resourceTable: "tier2.note_drafts",
      resourceId: params.visitId,
    },
    async (tx) => {
      // The lock stays on note_drafts even though the FIELD DATA now lives in
      // tier2.visit_note_field (W4-c): one anchor row keeps the serialization
      // documented above, instead of trading it for per-field locks nobody
      // reasoned about.
      const rows = (await tx.execute(sql`
        select visit_id from tier2.note_drafts
        where visit_id = ${params.visitId}
        for update
      `)) as unknown as { visit_id: string }[];
      if (rows.length === 0) return null;
      if (await visitLeftReview(tx, params.visitId)) return draftFrozen();
      const entry = await readNoteField(tx, params.visitId, params.fieldKey);
      if (!entry) return null;

      const lines: MedicationLine[] = Array.isArray(entry.value)
        ? ([...entry.value] as MedicationLine[])
        : [];
      const statuses: ReviewFieldStatus[] = Array.from(
        { length: lines.length },
        (_, i) => entry.lineStatuses?.[i] ?? "pending",
      );

      if (action.kind === "add") {
        // Physician-authored — no AI review needed on their own line.
        lines.push(actionLine!);
        statuses.push("edited");
      } else {
        if (params.lineIndex < 0 || params.lineIndex >= lines.length) {
          return null;
        }
        if (action.kind === "confirm") statuses[params.lineIndex] = "confirmed";
        else if (action.kind === "reject")
          statuses[params.lineIndex] = "rejected";
        else {
          lines[params.lineIndex] = actionLine!;
          statuses[params.lineIndex] = "edited";
        }
      }

      const next: ReviewFieldEntry = {
        ...entry,
        // Freeze the AI's original exactly once (FR-014 edit distance).
        aiValue: entry.aiValue === undefined ? entry.value : entry.aiValue,
        value: lines.length > 0 ? lines : null,
        lineStatuses: statuses,
        status: deriveMedicationStatus(statuses),
      };

      await writeNoteField(tx, {
        visitId: params.visitId,
        fieldKey: params.fieldKey,
        fieldType: field.type,
        entry: next,
        confirmedBy: ctx.memberId,
      });
      return written(next);
    },
  );
  return finishWrite(updated, "Linia sau schița nu mai există.");
}

// ---------------------------------------------------------------------------
// icd10 — nomenclature selection (TASK-041, FR-013). The ONLY way an icd10
// field gets a final value: codes are validated against tier1.icd10_codes
// and stored with their official Romanian labels — client-supplied names
// are ignored, free text cannot be committed.
// ---------------------------------------------------------------------------

export async function reviewIcd10ForContext(
  ctx: PracticeContext,
  params: { visitId: string; fieldKey: string; codes: string[] },
): Promise<
  | { ok: true; entry: ReviewFieldEntry }
  | { ok: false; error: CaptureFailure }
> {
  const gate = await requireDraftInReview(ctx, params.visitId);
  if ("error" in gate) return { ok: false, error: gate.error };
  const field = gate.schema.fields.find((f) => f.key === params.fieldKey);
  if (!field || field.safetyType !== "icd10") {
    return failure("VALIDATION", "Câmpul nu este de tip diagnostic ICD-10.");
  }

  const codes = [...new Set(params.codes)];
  if (codes.length === 0 || codes.length > 20) {
    return failure("VALIDATION", "Alegeți între 1 și 20 de coduri.");
  }

  const found = await db1
    .select({ code: icd10Codes.code, labelRo: icd10Codes.labelRo })
    .from(icd10Codes)
    .where(inArray(icd10Codes.code, codes));
  const byCode = new Map(found.map((r) => [r.code, r.labelRo]));
  const missing = codes.filter((c) => !byCode.has(c));
  if (missing.length > 0) {
    return failure(
      "VALIDATION",
      `Coduri inexistente în nomenclator: ${missing.join(", ")}.`,
    );
  }
  const selection: Icd10Selection[] = codes.map((code) => ({
    code,
    name: byCode.get(code)!,
  }));

  const updated = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note_draft.write",
      resourceTable: "tier2.note_drafts",
      resourceId: params.visitId,
    },
    async (tx) => {
      // The lock stays on note_drafts even though the FIELD DATA now lives in
      // tier2.visit_note_field (W4-c): one anchor row keeps the serialization
      // documented above, instead of trading it for per-field locks nobody
      // reasoned about.
      const rows = (await tx.execute(sql`
        select visit_id from tier2.note_drafts
        where visit_id = ${params.visitId}
        for update
      `)) as unknown as { visit_id: string }[];
      if (rows.length === 0) return null;
      if (await visitLeftReview(tx, params.visitId)) return draftFrozen();
      const entry = await readNoteField(tx, params.visitId, params.fieldKey);
      if (!entry) return null;

      const next: ReviewFieldEntry = {
        ...entry,
        aiValue: entry.aiValue === undefined ? entry.value : entry.aiValue,
        value: selection,
        status: "edited",
      };
      await writeNoteField(tx, {
        visitId: params.visitId,
        fieldKey: params.fieldKey,
        fieldType: field.type,
        entry: next,
        confirmedBy: ctx.memberId,
      });
      return written(next);
    },
  );
  return finishWrite(updated, "Schița sau câmpul nu mai există.");
}

// Shared gate for the per-field actions: the visit must be OURS and still
// in review, and the schema must load (field lookups validate against it).
async function requireDraftInReview(
  ctx: PracticeContext,
  visitId: string,
): Promise<{ schema: FormSchema } | { error: CaptureFailure }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "visit.read", resourceTable: "tier2.visits", resourceId: visitId },
    async (tx) =>
      (await tx.execute(sql`
        select note_template_version_id, status from tier2.visits
        where id = ${visitId} and physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as { note_template_version_id: string; status: string }[],
  );
  if (rows.length === 0) {
    return { error: { code: "GONE", message: "Vizita nu există sau nu vă aparține." } };
  }
  if (rows[0].status !== "draft_ready") {
    return {
      error: {
        code: "CONFLICT",
        message: "Schița nu mai este în revizuire (vizita a fost confirmată).",
      },
    };
  }
  const schema = await loadSchema(rows[0].note_template_version_id);
  if (!schema) {
    return {
      error: {
        code: "VALIDATION",
        message: "Schema formularului nu a putut fi încărcată.",
      },
    };
  }
  return { schema };
}

export type { Icd10Selection, MedicationLine };
