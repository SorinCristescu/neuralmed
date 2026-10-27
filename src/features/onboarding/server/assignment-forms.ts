import "server-only";

import { eq, sql } from "drizzle-orm";

import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import { consentKindForTemplate } from "@/features/onboarding/server/consent-record";
import type { ConsentSigner } from "@/features/patients/consentSigner";
import { readWhoFills } from "@/features/patients/server/messageSubject";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplateVersions } from "@/lib/db/tier1/schema";

// What the patient's two remote surfaces share (the e-mail link, #45, and the
// patient portal, #88): the forms an appointment still owes, each with its
// PINNED schema, and the checks a submission passes before anything is
// written. Each surface keeps its own credential (the link's key, the
// portal's account) and its own write context; the rules are these.

/** A form_assignment row, as both surfaces read it. */
export type AssignmentRow = {
  id: string;
  appointment_ref: string | null;
  form_template_ref: string;
  form_template_version: number;
  is_consent: boolean;
  required?: boolean;
  in_office_only: boolean;
  status?: string;
};

export type PinnedForm = {
  assignmentId: string;
  templateName: string;
  templateVersionId: string;
  isConsent: boolean;
  required: boolean;
  schema: FormSchema;
};

async function pinnedVersion(templateRef: string, version: number): Promise<{ id: string; schema: FormSchema } | null> {
  const [row] = await db1
    .select({ id: formTemplateVersions.id, schema: formTemplateVersions.schema })
    .from(formTemplateVersions)
    .where(sql`${formTemplateVersions.templateId} = ${templateRef} and ${formTemplateVersions.version} = ${version}`)
    .limit(1);
  if (!row) return null;
  const parsed = parseFormSchema(row.schema);
  return parsed.success ? { id: row.id, schema: parsed.data } : null;
}

/**
 * The forms to fill remotely, with their pinned schemas, and the titles of
 * those signed only at the cabinet. Schemas live in tier1 (non-PHI) and are
 * pinned per assignment: the patient signs the exact text that was current
 * when the form was assigned. A schema that no longer parses is skipped, so
 * the rest stay fillable.
 */
export async function pinForms(rows: AssignmentRow[]): Promise<{ forms: PinnedForm[]; inOffice: string[] }> {
  const forms: PinnedForm[] = [];
  const inOffice: string[] = [];
  for (const a of rows) {
    const version = await pinnedVersion(a.form_template_ref, a.form_template_version);
    if (!version) continue;
    // Signed only at the cabinet (Law 46/2003): named, not fillable remotely.
    if (a.in_office_only) {
      inOffice.push(version.schema.title);
      continue;
    }
    forms.push({
      assignmentId: a.id,
      templateName: version.schema.title,
      templateVersionId: version.id,
      isConsent: a.is_consent,
      required: a.required ?? false,
      schema: version.schema,
    });
  }
  return { forms, inOffice };
}

export type PreparedSubmission = {
  appointmentRef: string;
  version: { id: string; schema: FormSchema };
  consentKind: string | null;
  signer: ConsentSigner;
  physicianId: string | null;
};

export type PrepareFailure = "invalid" | "in_office_only" | "duplicate" | "unavailable" | "guardian_declaration";

/**
 * Everything checked before a remote submission writes: the form is fillable
 * remotely and still open, its pinned schema exists, a consent has a kind the
 * record can hold, and a minor's consent carries the Aparținător's
 * declaration (#46). Who signs is read from the record, never claimed by the
 * browser.
 */
export async function prepareAssignmentSubmission(input: {
  practiceId: string;
  patientId: string;
  target: AssignmentRow;
  guardianDeclared?: boolean;
}): Promise<{ ok: true; prepared: PreparedSubmission } | { ok: false; reason: PrepareFailure }> {
  const { target } = input;
  if (target.in_office_only) return { ok: false, reason: "in_office_only" };
  if (target.status === "completed") return { ok: false, reason: "duplicate" };
  // intake_responses.appointment_ref is NOT NULL while an assignment's is
  // nullable. Refuse rather than relax the column: an answer that belongs to no
  // encounter has nowhere in the record to hang.
  if (!target.appointment_ref) return { ok: false, reason: "invalid" };

  const version = await pinnedVersion(target.form_template_ref, target.form_template_version);
  if (!version) return { ok: false, reason: "invalid" };

  const [appt] = await db1
    .select({ physicianId: appointments.physicianId })
    .from(appointments)
    .where(eq(appointments.id, target.appointment_ref))
    .limit(1);

  // Resolve the consent kind BEFORE anything is written. An is_consent
  // assignment whose template carries no recognised starter key cannot produce
  // a lawful consent record — and completing the form without one would look
  // done and mean nothing. Refuse loudly instead; by construction the engine
  // only ever marks is_consent on templates it forked from a starter, so this
  // is a practice-configuration fault, not a patient-facing one.
  const consentKind = target.is_consent ? await consentKindForTemplate(target.form_template_ref) : null;
  if (target.is_consent && !consentKind) {
    console.error(
      `[forms] assignment ${target.id} is a consent but its template ${target.form_template_ref} ` +
        "has no known starter key — refusing to record an unclassifiable consent",
    );
    return { ok: false, reason: "invalid" };
  }

  // Who signs (#46), from the record: a minor's Aparținător signs a consent
  // only after the declaration. An unreadable record refuses a CONSENT (a
  // legal record is never attributed by guess) and lets anything else through
  // as the patient's.
  let signer: ConsentSigner;
  try {
    signer = (await readWhoFills(input.practiceId, input.patientId)).signer;
  } catch (err) {
    console.error("[forms] reading who signs failed:", err instanceof Error ? err.message : err);
    if (target.is_consent) return { ok: false, reason: "unavailable" };
    signer = { signedBy: "patient" };
  }
  if (target.is_consent && signer.signedBy === "guardian" && !input.guardianDeclared) {
    return { ok: false, reason: "guardian_declaration" };
  }

  return {
    ok: true,
    prepared: {
      appointmentRef: target.appointment_ref,
      version,
      consentKind,
      signer,
      physicianId: appt?.physicianId ?? null,
    },
  };
}
