import { eq, inArray, sql, type SQL } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, type Tier2Tx } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { icd10Codes, members } from "@/lib/db/tier1/schema";
import type { FormField, FormSchema } from "@/features/forms/schema";
import type {
  Icd10Selection,
  MedicationLine,
} from "@/lib/ai/extraction/extract";
import { bumpFormularyUse } from "@/features/medicines/server/formulary";
import { recordPrescribedCims } from "@/features/medicines/sync/prescribed-count";
import { canonicalFieldText, computeEditDistance } from "@/lib/text/edit-distance";
import {
  failure,
  loadSchema,
  validateEditValue,
  type ReviewFieldEntry,
} from "@/features/scribe/server/review";
import {
  evaluateReviewGate,
  isMedicationLines,
  type ReviewGate,
} from "@/features/scribe/review-gate";
import type { CaptureFailure } from "@/features/scribe/server/capture";
import { readNoteFields, writeDiagnoses } from "@/features/scribe/server/note-fields";
import {
  buildPrescriptionRows,
  writePrescriptionLines,
} from "@/features/scribe/server/prescription-lines";

// Note confirmation (TASK-042, PRD § API — scribe.confirmNote). The reviewed
// draft becomes an IMMUTABLE tier2.notes row (0013 trigger), its confirmed
// medication lines immutable tier2.prescription_line rows, and the FR-014
// edit-distance is computed and stored on the draft. Corrections never mutate
// the note — they append a tier2.note_amendments row (amendNoteForContext).
//
// DESIGN NOTE — the PRD signature is confirmNote({ visitId, icd10Codes,
// prescriptionLines }); our TASK-040/041 review already PERSISTS every code
// (nomenclature-validated) and every prescription line (individually
// confirmed) into note_drafts.fields as the physician works. Re-accepting
// them here would reopen the exact FR-012/FR-013 bypass the review closes, so
// confirmNote derives everything from the persisted draft — the single source
// of truth — and takes only { visitId }.
//
// The note is assembled and gated INSIDE the write transaction, from the
// note_drafts row read FOR UPDATE — never a stale pre-transaction snapshot —
// so a per-field edit racing the confirm is either included or loses the lock
// and is rejected (review.ts re-checks status under the same draft lock). The
// signed record can never silently drop or bake in unreviewed content.

type DraftFields = Record<string, ReviewFieldEntry>;

// A parameterized text[] literal — each code is bound, never interpolated
// (a raw `= any($1)`/array param mis-binds through postgres.js; see review.ts).
function textArray(values: string[]): SQL {
  if (values.length === 0) return sql`'{}'::text[]`;
  return sql`ARRAY[${sql.join(
    values.map((v) => sql`${v}`),
    sql`, `,
  )}]::text[]`;
}

function isIcd10Selections(v: unknown): v is Icd10Selection[] {
  return (
    Array.isArray(v) &&
    v.length > 0 &&
    typeof v[0] === "object" &&
    v[0] !== null &&
    "code" in (v[0] as object)
  );
}

// The confirm gate as a physician-facing failure, from the ONE shared gate
// (review-gate.ts) the review UI also uses — the button and the server can
// never disagree.
function gateFailure(gate: ReviewGate): CaptureFailure | null {
  if (gate.requiredUnresolved.length > 0) {
    const n = gate.requiredUnresolved.length;
    return {
      code: "VALIDATION",
      message: `${n} ${n === 1 ? "câmp obligatoriu nerezolvat" : "câmpuri obligatorii nerezolvate"} — confirmați-le înainte de a semna nota.`,
    };
  }
  if (gate.pendingMedicationLines > 0) {
    const n = gate.pendingMedicationLines;
    return {
      code: "VALIDATION",
      message: `${n} ${n === 1 ? "medicament neconfirmat" : "medicamente neconfirmate"} — confirmați fiecare linie înainte de a semna nota.`,
    };
  }
  return null;
}

type AssembledNote = {
  noteFields: Record<string, unknown>;
  icd10Codes: string[];
  /** The signed selections WITH their labels — the input to the queryable
   *  tier2.visit_diagnosis projection (W4-d). The codes array alone cannot
   *  carry a label, a rank or a certainty. */
  icd10Selections: { code: string; name: string }[];
  prescriptionLines: (MedicationLine & { confirmedAt: string })[];
  finalTextByKey: Record<string, string>;
  // Keys the physician actually reviewed (confirmed/edited/rejected) — the
  // only fields the FR-014 metric should score. Unreviewed pending fields are
  // not in the note and must not count as "confirmed without edits".
  scoredKeys: string[];
};

// Turn the reviewed draft into the confirmed record: note fields (confirmed/
// edited values only — pending & rejected are dropped), the flat ICD-10 code
// list, and the individually-confirmed prescription lines (rejected lines
// dropped).
function assembleNote(
  reviewable: FormField[],
  fields: DraftFields,
  confirmedAt: string,
): AssembledNote {
  const noteFields: Record<string, unknown> = {};
  const icd10: string[] = [];
  const icd10Selections: { code: string; name: string }[] = [];
  const prescriptionLines: (MedicationLine & { confirmedAt: string })[] = [];
  const finalTextByKey: Record<string, string> = {};
  const scoredKeys: string[] = [];

  for (const f of reviewable) {
    const e = fields[f.key];
    if (!e) continue;
    // Only reviewed fields are part of the note and the metric.
    if (e.status === "pending") continue;
    scoredKeys.push(f.key);

    if (f.safetyType === "medication") {
      const lines = isMedicationLines(e.value) ? e.value : [];
      const kept = lines.filter(
        (_, i) => (e.lineStatuses?.[i] ?? "pending") !== "rejected",
      );
      if (kept.length > 0) {
        noteFields[f.key] = kept;
        for (const l of kept) prescriptionLines.push({ ...l, confirmedAt });
      }
      finalTextByKey[f.key] = canonicalFieldText(kept.length > 0 ? kept : null);
    } else if (f.safetyType === "icd10") {
      // A rejected diagnosis is dropped, exactly like the generic branch —
      // its codes must never land in the signed note or icd10_codes.
      if (e.status !== "rejected" && isIcd10Selections(e.value)) {
        noteFields[f.key] = e.value;
        for (const s of e.value) {
          icd10.push(s.code);
          icd10Selections.push({ code: s.code, name: s.name });
        }
      }
    } else if (e.status !== "rejected" && e.value !== null) {
      noteFields[f.key] = e.value;
    }
  }

  // Dedupe by code, keeping the first label seen — a code appearing in two
  // fields is one diagnosis, and visit_diagnosis is unique on (visit, code).
  const seenCodes = new Set<string>();
  const uniqueSelections = icd10Selections.filter((s) =>
    seenCodes.has(s.code) ? false : (seenCodes.add(s.code), true),
  );

  return {
    noteFields,
    icd10Codes: [...new Set(icd10)],
    icd10Selections: uniqueSelections,
    prescriptionLines,
    finalTextByKey,
    scoredKeys,
  };
}

// The coded part of a signed note: the tier2.visit_diagnosis projection and,
// when medicines were prescribed, the prescription with its immutable lines.
// Shared by AI confirmation and the manual note so both write the clinical
// record identically. Runs inside the caller's note transaction.
export async function writeCodedRecord(
  tx: Tier2Tx,
  params: {
    ctx: PracticeContext;
    noteId: string;
    visitId: string;
    patientId: string;
    /** YYYY-MM-DD — billing/reimbursement resolve as of the visit date (§3). */
    visitDate: string;
    confirmedAt: string;
    icd10Selections: { code: string; name: string }[];
    prescriptionLines: (MedicationLine & { confirmedAt: string })[];
  },
): Promise<void> {
  const { ctx, noteId, patientId, confirmedAt } = params;
  // W4-d: the queryable projection of the SIGNED diagnoses. tier2.notes stays
  // the immutable record (trigger-enforced, Law 95/2006); these rows are an
  // index over it, written once at confirmation, and they carry the rank and
  // certainty a text[] cannot.
  if (params.icd10Selections.length > 0) {
    await writeDiagnoses(tx, {
      visitId: params.visitId,
      practiceId: ctx.practiceId,
      selections: params.icd10Selections.map((s) => ({
        code: s.code,
        label: s.name,
      })),
    });
  }

  if (params.prescriptionLines.length === 0) return;
  // For nomenclator-bound lines, re-validate existence (backstop, like
  // ICD-10) and embed the point-in-time price/reimbursement snapshot resolved
  // at the visit date (§3). tier1 reads only — no PHI leaves.
  const rows = await buildPrescriptionRows(params.prescriptionLines, params.visitDate);
  // The parafă is frozen on the prescription (0083): the row is immutable, and
  // a later profile change must not alter who the record says prescribed.
  const [me] = await db1
    .select({ parafa: members.parafa })
    .from(members)
    .where(eq(members.id, ctx.memberId))
    .limit(1);
  const signerParafa = me?.parafa?.trim() || null;
  // `kind` is left at its 'simple' default DELIBERATELY. Whether a
  // prescription is issued on the compensated regime is an administrative
  // decision the physician makes, not something to infer from the fact that
  // its medicines happen to carry a sublist — a wrong `kind` misreports to
  // CNAS. The choice arrives with the prescribing surface in W7.
  const rxRows = (await tx.execute(sql`
    insert into tier2.prescriptions
      (note_id, visit_id, practice_id, physician_id, patient_id,
       issued_at, confirmed_by, confirmed_at, signer_parafa)
    values
      (${noteId}, ${params.visitId}, ${ctx.practiceId}, ${ctx.memberId},
       ${patientId},
       ${confirmedAt}::timestamptz, ${ctx.memberId},
       ${confirmedAt}::timestamptz, ${signerParafa})
    returning id
  `)) as unknown as { id: string }[];

  // W5-c: the row model. Every line reaching here is already confirmed by the
  // physician. The table's NOT NULL + CHECK + immutability trigger are what
  // make that structural rather than a promise (0064).
  await writePrescriptionLines(tx, {
    prescriptionId: rxRows[0].id,
    practiceId: ctx.practiceId,
    physicianId: ctx.memberId,
    patientId,
    confirmedBy: ctx.memberId,
    rows,
  });
}

// Post-commit bookkeeping for prescribed medicines. Best-effort: the note is
// already durably signed, so a counter miss never blocks care.
export async function recordPrescribedMedicines(
  ctx: PracticeContext,
  cims: string[],
): Promise<void> {
  if (cims.length === 0) return;
  // The anonymous tier1 aggregate (§11) — the ONLY signal the
  // withdrawn-active-medicine check reads.
  await recordPrescribedCims(cims).catch(() => {});
  // What the physician actually prescribes rises in THEIR own list (§7.4).
  await bumpFormularyUse(ctx.practiceId, ctx.memberId, cims).catch(() => {});
}

export async function confirmNoteForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<
  | { ok: true; noteId: string; editDistance: unknown }
  | { ok: false; error: CaptureFailure }
> {
  // Early audited read: ownership + status + schema, plus a fast gate for a
  // clean rejection. The transaction below re-reads the draft under a row lock
  // and re-gates authoritatively — this read is a UX shortcut, not the guard.
  const loaded = await loadDraftForConfirm(ctx, params.visitId);
  if ("error" in loaded) return { ok: false, error: loaded.error };
  const { schema } = loaded;
  const earlyGate = gateFailure(evaluateReviewGate(schema, loaded.fields));
  if (earlyGate) return { ok: false, error: earlyGate };

  const reviewable = schema.fields.filter((f) => f.type !== "section");

  const written = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note.confirm",
      resourceTable: "tier2.notes",
      resourceId: params.visitId,
      patientId: loaded.patientId,
    },
    async (tx) => {
      // Serialize concurrent confirms on this visit (the loser sees
      // 'confirmed' and is rejected; notes.visit_id UNIQUE is the backstop).
      const vrows = (await tx.execute(sql`
        select status, patient_id, note_template_version_id,
               coalesce(started_at, created_at) as visit_at
        from tier2.visits
        where id = ${params.visitId} and physician_id = ${ctx.memberId}
        for update
      `)) as unknown as {
        status: string;
        patient_id: string;
        note_template_version_id: string;
        visit_at: Date;
      }[];
      if (vrows.length === 0) return { gone: true as const };
      if (vrows[0].status !== "draft_ready") return { conflict: true as const };
      const patientId = vrows[0].patient_id;
      const templateVersionId = vrows[0].note_template_version_id;
      // Billing/reimbursement resolves AS OF the visit date (§3), not today.
      const visitDate = new Date(vrows[0].visit_at).toISOString().slice(0, 10);

      // FRESH draft under the SAME row lock the review write path takes — a
      // concurrent per-field edit is either already committed (and read here)
      // or blocked until this commits (and then rejected by review.ts).
      // The lock stays on note_drafts (W4-c): it is what serializes this
      // against the per-field review writes, exactly as the comment above
      // describes. Only the field DATA moved to tier2.visit_note_field.
      const drows = (await tx.execute(sql`
        select visit_id from tier2.note_drafts
        where visit_id = ${params.visitId}
        for update
      `)) as unknown as { visit_id: string }[];
      if (drows.length === 0) return { gone: true as const };
      const fields = (await readNoteFields(tx, params.visitId)) as DraftFields;

      // Authoritative gate on the fresh fields.
      const gate = gateFailure(evaluateReviewGate(schema, fields));
      if (gate) return { gate };

      const confirmedAt = new Date().toISOString();
      const assembled = assembleNote(reviewable, fields, confirmedAt);
      const editDistance = computeEditDistance(
        fields,
        assembled.scoredKeys,
        assembled.finalTextByKey,
      );

      const noteRows = (await tx.execute(sql`
        insert into tier2.notes
          (visit_id, practice_id, physician_id, patient_id,
           template_version_id, fields, icd10_codes, confirmed_by)
        values
          (${params.visitId}, ${ctx.practiceId}, ${ctx.memberId}, ${patientId},
           ${templateVersionId}, ${JSON.stringify(assembled.noteFields)}::jsonb,
           ${textArray(assembled.icd10Codes)}, ${ctx.memberId})
        returning id
      `)) as unknown as { id: string }[];
      const noteId = noteRows[0].id;

      await writeCodedRecord(tx, {
        ctx,
        noteId,
        visitId: params.visitId,
        patientId,
        visitDate,
        confirmedAt,
        icd10Selections: assembled.icd10Selections,
        prescriptionLines: assembled.prescriptionLines,
      });

      await tx.execute(sql`
        update tier2.note_drafts
        set edit_distance = ${JSON.stringify(editDistance)}::jsonb
        where visit_id = ${params.visitId}
      `);

      await tx.execute(sql`
        update tier2.visits
        set status = 'confirmed', processing_error = null
        where id = ${params.visitId}
      `);

      const prescribedCims = assembled.prescriptionLines
        .map((l) => l.cimCode)
        .filter((c): c is string => typeof c === "string" && c !== "");
      return { noteId, editDistance, prescribedCims };
    },
  );

  if ("gone" in written) return failure("GONE", "Vizita nu mai există.");
  if ("conflict" in written) {
    return failure("CONFLICT", "Nota a fost deja confirmată.");
  }
  if ("gate" in written && written.gate) {
    return { ok: false, error: written.gate };
  }
  await recordPrescribedMedicines(ctx, written.prescribedCims);
  return { ok: true, noteId: written.noteId, editDistance: written.editDistance };
}

type LoadedDraft = {
  schema: FormSchema;
  fields: DraftFields;
  patientId: string;
};

// Audited read for the fast-fail path: the visit must be OURS and still in
// review, its draft must exist, and the schema must load.
async function loadDraftForConfirm(
  ctx: PracticeContext,
  visitId: string,
): Promise<LoadedDraft | { error: CaptureFailure }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note_draft.read",
      resourceTable: "tier2.note_drafts",
      resourceId: visitId,
    },
    async (tx) => {
      const base = (await tx.execute(sql`
        select v.status, v.patient_id, v.note_template_version_id,
               d.visit_id as draft_anchor
        from tier2.visits v
        left join tier2.note_drafts d on d.visit_id = v.id
        where v.id = ${visitId} and v.physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        status: string;
        patient_id: string;
        note_template_version_id: string;
        draft_anchor: string | null;
      }[];
      if (base.length === 0) return [];
      // W4-c: field values come from tier2.visit_note_field. `draft_anchor` is
      // the note_drafts row's existence — still required, since it carries the
      // lock the transaction below takes.
      const fields = base[0].draft_anchor
        ? ((await readNoteFields(tx, visitId)) as DraftFields)
        : null;
      return [{ ...base[0], draft_fields: fields }];
    },
  );
  if (rows.length === 0) {
    return { error: { code: "GONE", message: "Vizita nu există sau nu vă aparține." } };
  }
  const v = rows[0];
  if (v.status !== "draft_ready") {
    return {
      error: {
        code: "CONFLICT",
        message:
          v.status === "confirmed"
            ? "Nota a fost deja confirmată."
            : "Vizita nu are o schiță în revizuire.",
      },
    };
  }
  if (!v.draft_fields) {
    return { error: { code: "VALIDATION", message: "Vizita nu are o schiță de confirmat." } };
  }
  const schema = await loadSchema(v.note_template_version_id);
  if (!schema) {
    return { error: { code: "VALIDATION", message: "Schema formularului nu a putut fi încărcată." } };
  }
  return { schema, fields: v.draft_fields, patientId: v.patient_id };
}

// ---------------------------------------------------------------------------
// amendment path (note_amendments). A confirmed note is immutable; a
// correction appends a superseding amendment row. The rich amendment REVIEW
// UI lands with the manual-note work (TASK-044) — this is the server seam:
// the corrected field map + a reason, values shape-checked against the
// schema, ICD-10 codes re-validated against the nomenclature.
// ---------------------------------------------------------------------------

// Every provided field value must match its schema field's shape — an
// immutable amendment can never persist a malformed value (mirrors what
// reviewFieldForContext enforces per action for the draft).
function validateAmendmentFields(
  schema: FormSchema,
  fields: Record<string, unknown>,
): CaptureFailure | null {
  const byKey = new Map(schema.fields.map((f) => [f.key, f]));
  for (const [key, value] of Object.entries(fields)) {
    const f = byKey.get(key);
    if (!f || f.type === "section") {
      return { code: "VALIDATION", message: `Câmp necunoscut în corecție: ${key}.` };
    }
    if (f.safetyType === "medication") {
      if (
        !Array.isArray(value) ||
        value.some(
          (l) =>
            typeof (l as MedicationLine)?.drug !== "string" ||
            (l as MedicationLine).drug.trim() === "",
        )
      ) {
        return { code: "VALIDATION", message: `Medicație invalidă la câmpul „${f.label}”.` };
      }
    } else if (f.safetyType === "icd10") {
      if (
        !Array.isArray(value) ||
        value.some(
          (s) =>
            typeof (s as Icd10Selection)?.code !== "string" ||
            typeof (s as Icd10Selection)?.name !== "string",
        )
      ) {
        return { code: "VALIDATION", message: `Diagnostic invalid la câmpul „${f.label}”.` };
      }
    } else {
      const v = validateEditValue(f, value);
      if (!v.ok) return { code: "VALIDATION", message: `„${f.label}”: ${v.message}` };
    }
  }
  return null;
}

export async function amendNoteForContext(
  ctx: PracticeContext,
  params: {
    visitId: string;
    fields: Record<string, unknown>;
    icd10Codes: string[];
    reason: string;
  },
): Promise<
  | { ok: true; amendmentId: string; supersedesNoteId: string }
  | { ok: false; error: CaptureFailure }
> {
  const reason = params.reason.trim();
  if (reason.length < 3 || reason.length > 1000) {
    return failure("VALIDATION", "Motivul corecției este obligatoriu (3–1000 caractere).");
  }

  // Read the visit + the base note (ownership + schema source), audited.
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "note.read", resourceTable: "tier2.notes", resourceId: params.visitId },
    async (tx) =>
      (await tx.execute(sql`
        select v.patient_id, v.note_template_version_id, n.id as note_id
        from tier2.visits v
        join tier2.notes n on n.visit_id = v.id
        where v.id = ${params.visitId} and v.physician_id = ${ctx.memberId}
        limit 1
      `)) as unknown as {
        patient_id: string;
        note_template_version_id: string;
        note_id: string;
      }[],
  );
  if (rows.length === 0) {
    return failure("GONE", "Nu există o notă confirmată de corectat pentru această vizită.");
  }
  const { patient_id: patientId, note_template_version_id: templateVersionId, note_id: baseNoteId } = rows[0];

  const schema = await loadSchema(templateVersionId);
  if (!schema) {
    return failure("VALIDATION", "Schema formularului nu a putut fi încărcată.");
  }
  const shapeError = validateAmendmentFields(schema, params.fields);
  if (shapeError) return { ok: false, error: shapeError };

  // ICD-10 codes must still come from the nomenclature (FR-013 holds for
  // amendments too — a correction can never introduce a free-text code).
  const codes = [...new Set(params.icd10Codes)];
  if (codes.length > 20) {
    return failure("VALIDATION", "Prea multe coduri ICD-10.");
  }
  if (codes.length > 0) {
    const found = await db1
      .select({ code: icd10Codes.code })
      .from(icd10Codes)
      .where(inArray(icd10Codes.code, codes));
    const known = new Set(found.map((r) => r.code));
    const missing = codes.filter((c) => !known.has(c));
    if (missing.length > 0) {
      return failure("VALIDATION", `Coduri inexistente în nomenclator: ${missing.join(", ")}.`);
    }
  }

  const written = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "note.write",
      resourceTable: "tier2.note_amendments",
      resourceId: params.visitId,
      patientId,
    },
    async (tx) => {
      // Lock the base note row so concurrent amendments serialize — the chain
      // stays linear (each supersedes the previous head, never forks).
      await tx.execute(sql`
        select id from tier2.notes where id = ${baseNoteId} for update
      `);
      const head = (await tx.execute(sql`
        select id from tier2.note_amendments
        where visit_id = ${params.visitId}
        order by confirmed_at desc
        limit 1
      `)) as unknown as { id: string }[];
      const supersedesNoteId = head.length > 0 ? head[0].id : baseNoteId;

      const inserted = (await tx.execute(sql`
        insert into tier2.note_amendments
          (visit_id, practice_id, physician_id, patient_id, template_version_id,
           fields, icd10_codes, supersedes_note_id, reason, confirmed_by)
        values
          (${params.visitId}, ${ctx.practiceId}, ${ctx.memberId}, ${patientId},
           ${templateVersionId}, ${JSON.stringify(params.fields)}::jsonb,
           ${textArray(codes)}, ${supersedesNoteId}, ${reason}, ${ctx.memberId})
        returning id
      `)) as unknown as { id: string }[];
      return { amendmentId: inserted[0].id, supersedesNoteId };
    },
  );

  return { ok: true, ...written };
}
