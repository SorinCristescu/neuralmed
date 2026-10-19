import "server-only";

import { createElement } from "react";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { and, desc, eq, gt, sql } from "drizzle-orm";

import { documentEntry, type DocumentKind } from "@/features/documents/catalogue";
import { signAndArchive } from "@/features/documents/server/sign-step";
import { buildVisitContext } from "@/features/documents/server/issue";
import { parseFormSchema, type FormField, type FormSchema } from "@/features/forms/schema";
import { buildDefaultValues, buildFormValuesSchema } from "@/features/forms/values";
import { isCodedField } from "@/features/scribe/coded-fields";
import { validateCodedFields } from "@/features/scribe/server/manual";
import type { Icd10Selection, MedicationLine } from "@/lib/ai/extraction/extract";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  members,
  practices,
} from "@/lib/db/tier1/schema";
import { registerPdfFonts } from "@/lib/pdf/fonts";
import {
  FormDocumentPdf,
  type FormDocumentSection,
} from "@/lib/pdf/form-document";

// Medical documents issued from a FORM (0080), the successor of the
// {{placeholder}} bodies in catalogue.ts. A practice's active medical_document
// template whose schema names a documentKind is the form for that kind; the
// physician fills it (prefilled from the confirmed consultation), and issuing
// validates it, renders the PDF, archives it like every issued document, and
// keeps the VALUES in tier2.visit_document.
//
// The confirmed-note gate is the same as the text flow: no signed note, no
// document — a document states what the consultation concluded.

export type DocumentFormRef = {
  templateId: string;
  versionId: string;
  schema: FormSchema;
};

/** The practice's published form for a document kind, or null. */
export async function resolveDocumentForm(
  practiceId: string,
  kind: DocumentKind,
): Promise<DocumentFormRef | null> {
  const rows = await db1
    .select({
      templateId: formTemplates.id,
      versionId: formTemplateVersions.id,
      schema: formTemplateVersions.schema,
    })
    .from(formTemplates)
    .innerJoin(
      formTemplateVersions,
      and(
        eq(formTemplateVersions.templateId, formTemplates.id),
        eq(formTemplateVersions.version, formTemplates.currentVersion),
      ),
    )
    .where(
      and(
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.kind, "medical_document"),
        eq(formTemplates.status, "active"),
        gt(formTemplates.currentVersion, 0),
      ),
    )
    .orderBy(desc(formTemplates.updatedAt));
  for (const row of rows) {
    const parsed = parseFormSchema(row.schema);
    if (parsed.success && parsed.data.documentKind === kind) {
      return { templateId: row.templateId, versionId: row.versionId, schema: parsed.data };
    }
  }
  return null;
}

/** The document kinds this practice has a published form for. */
export async function documentFormKinds(practiceId: string): Promise<Set<DocumentKind>> {
  const rows = await db1
    .select({ schema: formTemplateVersions.schema })
    .from(formTemplates)
    .innerJoin(
      formTemplateVersions,
      and(
        eq(formTemplateVersions.templateId, formTemplates.id),
        eq(formTemplateVersions.version, formTemplates.currentVersion),
      ),
    )
    .where(
      and(
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.kind, "medical_document"),
        eq(formTemplates.status, "active"),
        gt(formTemplates.currentVersion, 0),
      ),
    );
  const kinds = new Set<DocumentKind>();
  for (const row of rows) {
    const kind = (row.schema as { documentKind?: DocumentKind })?.documentKind;
    if (kind) kinds.add(kind);
  }
  return kinds;
}

export type DocumentFailure = { code: "GONE" | "VALIDATION" | "UNCONFIRMED"; message: string };

const UNCONFIRMED: DocumentFailure = {
  code: "UNCONFIRMED",
  message: "Documentul se emite după confirmarea notei consultației.",
};

type VisitSource = {
  patientId: string;
  patientName: string;
  birthDate: string | null;
  cnp: string | null;
  consultDate: string;
  noteFields: Record<string, unknown>;
  diagnoses: Icd10Selection[];
  lines: MedicationLine[];
};

async function readVisitSource(
  ctx: PracticeContext,
  visitId: string,
): Promise<VisitSource | null> {
  return runWithAuditedPracticeContext(
    ctx,
    { action: "note.read", resourceTable: "tier2.notes", resourceId: visitId },
    async (tx) => {
      const visit = await buildVisitContext(tx, visitId);
      if (!visit) return null;
      const [extra] = (await tx.execute(sql`
        select n.fields, p.cnp
        from tier2.notes n join tier2.patients p on p.id = n.patient_id
        where n.visit_id = ${visitId}
        limit 1
      `)) as unknown as { fields: Record<string, unknown>; cnp: string | null }[];
      const dx = (await tx.execute(sql`
        select icd10_code, icd10_label from tier2.visit_diagnosis
        where visit_id = ${visitId}
        order by case when rank = 'principal' then 0 else 1 end, icd10_code
      `)) as unknown as { icd10_code: string; icd10_label: string }[];
      const lines = (await tx.execute(sql`
        select pl.commercial_name, pl.dose, pl.frequency, pl.duration_text, pl.cim_code
        from tier2.prescription_line pl
        join tier2.prescriptions pr on pr.id = pl.prescription_id
        where pr.visit_id = ${visitId}
        order by pl.line_no
      `)) as unknown as {
        commercial_name: string;
        dose: string | null;
        frequency: string | null;
        duration_text: string | null;
        cim_code: string | null;
      }[];
      return {
        patientId: visit.patientId,
        patientName: visit.patientName,
        birthDate: visit.patientBirthDate,
        cnp: extra?.cnp ?? null,
        consultDate: visit.visitDate,
        noteFields: extra?.fields ?? {},
        diagnoses: dx.map((d) => ({ code: d.icd10_code, name: d.icd10_label })),
        lines: lines.map((l) => ({
          drug: l.commercial_name,
          dose: l.dose,
          frequency: l.frequency,
          duration: l.duration_text,
          cimCode: l.cim_code,
        })),
      };
    },
  );
}

/**
 * Starting values for the form: the consultation's signed diagnoses and
 * prescription lines fill the coded fields, and a note field with the SAME
 * key fills a plain field. Everything else starts empty — the next step
 * drafts those from the transcript.
 */
function initialValuesFor(schema: FormSchema, src: VisitSource): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of schema.fields) {
    if (field.type === "section") continue;
    if (field.safetyType === "icd10") {
      values[field.key] = src.diagnoses;
    } else if (field.safetyType === "medication") {
      values[field.key] = src.lines;
    } else {
      const fromNote = src.noteFields[field.key];
      if (typeof fromNote === "string" && (field.type === "text" || field.type === "textarea")) {
        values[field.key] = fromNote;
      }
    }
  }
  return values;
}

export type PreparedFormDocument = {
  title: string;
  schema: FormSchema;
  initialValues: Record<string, unknown>;
};

export async function prepareFormDocumentForContext(
  ctx: PracticeContext,
  input: { visitId: string; kind: DocumentKind },
): Promise<{ ok: true; data: PreparedFormDocument } | { ok: false; error: DocumentFailure }> {
  const form = await resolveDocumentForm(ctx.practiceId, input.kind);
  if (!form) return { ok: false, error: { code: "GONE", message: "Cabinetul nu are un formular pentru acest document." } };
  const src = await readVisitSource(ctx, input.visitId);
  if (!src) return { ok: false, error: UNCONFIRMED };
  return {
    ok: true,
    data: {
      title: documentEntry(input.kind)?.name ?? form.schema.title,
      schema: form.schema,
      initialValues: initialValuesFor(form.schema, src),
    },
  };
}

/** "1980-05-05" → "05.05.1980", the way Romanian documents write dates. */
function roDate(iso: string | null): string {
  if (!iso) return "";
  const [y, m, d] = iso.slice(0, 10).split("-");
  return d && m && y ? `${d}.${m}.${y}` : iso;
}

function optionLabel(field: FormField, value: string): string {
  return field.options?.find((o) => o.value === value)?.label ?? value;
}

function lineText(l: MedicationLine): string {
  return [l.drug, l.dose, l.frequency, l.duration && `durată: ${l.duration}`]
    .filter(Boolean)
    .join(" · ");
}

/** The form's fields as printable sections, in schema order. */
export function documentSections(
  schema: FormSchema,
  values: Record<string, unknown>,
): FormDocumentSection[] {
  const sections: FormDocumentSection[] = [{ heading: null, rows: [] }];
  for (const field of schema.fields) {
    if (field.type === "section") {
      sections.push({ heading: field.label, rows: [] });
      continue;
    }
    const v = values[field.key];
    let text = "";
    if (field.safetyType === "icd10" && Array.isArray(v)) {
      text = (v as Icd10Selection[]).map((s) => `${s.code} — ${s.name}`).join("\n");
    } else if (field.safetyType === "medication" && Array.isArray(v)) {
      text = (v as MedicationLine[]).map(lineText).join("\n");
    } else if (Array.isArray(v)) {
      text = v.map((x) => optionLabel(field, String(x))).join(", ");
    } else if (typeof v === "boolean") {
      text = v ? "Da" : "Nu";
    } else if (typeof v === "string") {
      text = field.options ? optionLabel(field, v) : v.trim();
    }
    sections[sections.length - 1].rows.push({ label: field.label, value: text });
  }
  return sections.filter((s) => s.rows.length > 0);
}

async function documentHeader(ctx: PracticeContext) {
  const [row] = await db1
    .select({
      practiceName: practices.name,
      addressLine: practices.addressLine,
      city: practices.city,
      county: practices.county,
      cnasDetails: practices.cnasDetails,
      physicianName: members.displayName,
      specialty: members.specialty,
      parafa: members.parafa,
    })
    .from(members)
    .innerJoin(practices, eq(practices.id, members.practiceId))
    .where(eq(members.id, ctx.memberId))
    .limit(1);
  const cnas = (row?.cnasDetails ?? {}) as { contractNumber?: string; cui?: string };
  return {
    practice: {
      name: row?.practiceName ?? "Cabinet medical",
      address: [row?.addressLine, row?.city, row?.county].filter(Boolean).join(", "),
      cui: cnas.cui ?? "",
      contractNumber: cnas.contractNumber ?? "",
    },
    physician: {
      name: row?.physicianName ?? "Medic",
      specialty: row?.specialty ?? "",
      parafa: row?.parafa ?? "",
    },
  };
}

export async function issueFormDocumentForContext(
  ctx: PracticeContext,
  input: { visitId: string; kind: DocumentKind; values: Record<string, unknown> },
): Promise<{ ok: true; documentId: string } | { ok: false; error: DocumentFailure }> {
  const form = await resolveDocumentForm(ctx.practiceId, input.kind);
  if (!form) return { ok: false, error: { code: "GONE", message: "Formularul documentului nu mai există." } };

  // Re-run the confirmed-note gate at issue time — never carried over from
  // the prepare step.
  const src = await readVisitSource(ctx, input.visitId);
  if (!src) return { ok: false, error: UNCONFIRMED };

  // Plain fields through the form's own values validator; coded fields
  // (ICD-10, medicines) through the nomenclature checks the manual note uses.
  const coded = form.schema.fields.filter(isCodedField);
  const plainSchema: FormSchema = {
    ...form.schema,
    fields: form.schema.fields.filter((f) => !isCodedField(f)),
  };
  // Absent optional fields count as blank, as the renderer would send them.
  const plain = buildFormValuesSchema(plainSchema).safeParse({
    ...buildDefaultValues(plainSchema),
    ...input.values,
  });
  if (!plain.success) {
    const first = plain.error.issues[0];
    const field = form.schema.fields.find((f) => f.key === String(first?.path[0]));
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: field ? `${field.label}: ${first.message}` : "Formularul conține erori.",
      },
    };
  }
  const codedResult = await validateCodedFields(coded, input.values);
  if ("error" in codedResult) {
    return { ok: false, error: { code: "VALIDATION", message: codedResult.error } };
  }
  const values = { ...(plain.data as Record<string, unknown>), ...codedResult.noteFields };

  const title = documentEntry(input.kind)?.name ?? form.schema.title;
  const header = await documentHeader(ctx);
  const issuedAt = new Date().toISOString();
  registerPdfFonts();
  const pdf = await renderToBuffer(
    createElement(FormDocumentPdf, {
      data: {
        title: form.schema.title || title,
        ...header,
        patient: {
          name: src.patientName,
          birthDate: roDate(src.birthDate),
          cnp: src.cnp ?? "",
        },
        consultDate: roDate(src.consultDate),
        sections: documentSections(form.schema, values),
        issuedAt,
      },
    }) as React.ReactElement<DocumentProps>,
  );

  const archived = await signAndArchive(ctx, {
    documentKind: "issued_document",
    patientId: src.patientId,
    visitId: input.visitId,
    title: `${title} — ${issuedAt.slice(0, 10)}`,
    bytes: new Uint8Array(pdf),
    parafa: header.physician.parafa,
  });
  if (!archived.ok) {
    return { ok: false, error: { code: "GONE", message: archived.error.message } };
  }

  // The values, kept next to the PDF (0080). Best-effort only in the sense
  // that the PDF is already archived and is the issued artefact; a failure
  // here is logged loudly rather than reported as a failed issue.
  try {
    await runWithAuditedPracticeContext(
      ctx,
      {
        action: "visit_document.write",
        resourceTable: "tier2.visit_document",
        patientId: src.patientId,
      },
      (tx) =>
        tx.execute(sql`
          insert into tier2.visit_document
            (practice_id, patient_id, physician_id, visit_id, document_kind,
             form_template_version_id, "values", source, status,
             issued_document_id, issued_at)
          values (${ctx.practiceId}, ${src.patientId}, ${ctx.memberId}, ${input.visitId},
                  ${input.kind}, ${form.versionId}, ${JSON.stringify(values)}::jsonb,
                  'manual', 'issued', ${archived.document.documentId}, ${issuedAt}::timestamptz)
        `),
    );
  } catch (err) {
    console.error(
      `[documents] issued ${archived.document.documentId} but could not store its values:`,
      err instanceof Error ? err.message : err,
    );
  }

  return { ok: true, documentId: archived.document.documentId };
}
