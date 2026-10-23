import "server-only";

import { sql } from "drizzle-orm";

import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import {
  consentKindForTemplate,
  recordConsent,
} from "@/features/onboarding/server/consent-record";
import { persistSubmission } from "@/features/forms/server/submit";
import { guardianDeclaration, type ConsentSigner } from "@/features/patients/consentSigner";
import { readWhoFills } from "@/features/patients/server/messageSubject";
import {
  lookupAccessKey,
  type KeyFailure,
  type KeyedInvitation,
} from "@/features/onboarding/server/access-keys";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplateVersions } from "@/lib/db/tier1/schema";
import { eq } from "drizzle-orm";

// The invitation link: the surface 0069 minted tokens for and never built.
//
// ⚠️ MULTI-USE, deliberately — 0069's comment says "single-use". That was
// written for a link carrying ONE form. This link lists everything a patient
// owes for an appointment, and a patient who signs the GDPR consent and comes
// back tomorrow for the intake form must find the link still working. It stays
// live until every assignment is completed or `expires_at` passes; the
// single-use property that actually matters — a form cannot be answered twice —
// is enforced per assignment by intake_responses_assignment_unique (0075).
//
// ⚠️ IN-OFFICE ASSIGNMENTS ARE FILTERED OUT OF THE LISTING. The DB CHECK
// (form_assignment_in_office_channel) refuses a 'link' completion on them, but
// refusing at SUBMIT means the patient filled the audio-recording consent and
// then got an error. The filter is the guard; the CHECK is the backstop.
//
// ⚠️ practice_id ALWAYS comes from the invitation row, never from the request.
// tier2.consents grants practice visibility through patient_visible(), so a
// consent written against a caller-supplied practice would MANUFACTURE access
// to that patient for a practice that never treated them.

export type InvitationAssignment = {
  assignmentId: string;
  templateName: string;
  templateVersionId: string;
  isConsent: boolean;
  required: boolean;
  schema: FormSchema;
};

export type ResolvedInvitation = {
  practiceId: string;
  practiceName: string;
  patientId: string;
  appointmentRef: string | null;
  assignments: InvitationAssignment[];
  /** Titles of the forms that are signed only at the cabinet (recording consent). */
  inOffice: string[];
  /** A minor (or a patient with an Aparținător): the child's first name; their Aparținător fills the forms (#40). */
  forChild: string | null;
  /** What the Aparținător ticks before signing a consent (#46); null for the patient. */
  guardianDeclaration: string | null;
};

/** "unavailable": the record could not be read just now — retryable. */
export type InvitationFailure = KeyFailure | { reason: "unavailable" };

/**
 * The invitation row for a raw key, or why it cannot be used. Any key works:
 * a message key, a screen key, or a link sent before 0102 (access-keys.ts).
 *
 * ⚠️ THE KEY CARRIES ITS OWN PRACTICE. tier2 is FORCE-RLS and every read needs
 * `app.practice_id` set, but the practice is IN the row we are trying to read.
 * So the key is `<practiceId>.<secret>`: the prefix opens the right system
 * context, and the hash covers the WHOLE string, so a forged prefix simply
 * fails to match.
 */
async function loadInvitation(
  token: string,
): Promise<KeyedInvitation | InvitationFailure> {
  return lookupAccessKey(token);
}

/**
 * Open an invitation: what this patient still owes, with the pinned schema for
 * each form. Stamps `opened_at`/`status='opened'` on first use.
 */
export async function resolveInvitation(
  token: string,
): Promise<ResolvedInvitation | InvitationFailure> {
  const row = await loadInvitation(token);
  if ("reason" in row) return row;
  if (!row.patient_id) return { reason: "invalid" };

  const practice = await db1.query.practices.findFirst({
    columns: { name: true },
    where: (p, { eq: is }) => is(p.id, row.practice_id),
  });
  if (!practice) return { reason: "invalid" };

  const assignments = await runWithAuditedSystemContext(
    row.practice_id,
    {
      action: "form_assignment.read",
      resourceTable: "tier2.form_assignment",
      patientId: row.patient_id,
    },
    async (tx) => {
      await tx.execute(sql`
        update tier2.patient_invitation
        set opened_at = coalesce(opened_at, now()),
            status = case when status = 'sent' then 'opened' else status end,
            updated_at = now()
        where id = ${row.id}
      `);
      // Only THIS appointment's forms: a patient with two future visits must
      // not see the same consent twice, nor answer for the wrong visit.
      return (await tx.execute(sql`
        select id, form_template_ref, form_template_version, is_consent, required, in_office_only
        from tier2.form_assignment
        where patient_id = ${row.patient_id}
          and practice_id = ${row.practice_id}
          and status in ('pending', 'in_progress')
          and (${row.appointment_ref}::uuid is null or appointment_ref = ${row.appointment_ref}::uuid)
        order by is_consent desc, assigned_at
      `)) as unknown as {
        id: string;
        form_template_ref: string;
        form_template_version: number;
        is_consent: boolean;
        required: boolean;
        in_office_only: boolean;
      }[];
    },
  );

  // Schemas live in tier1 (non-PHI) and are pinned per assignment: the patient
  // signs the exact text that was current when the form was assigned, not
  // whatever the practice has published since.
  const resolved: InvitationAssignment[] = [];
  const inOffice: string[] = [];
  for (const a of assignments) {
    const [version] = await db1
      .select({
        id: formTemplateVersions.id,
        schema: formTemplateVersions.schema,
        name: formTemplateVersions.templateId,
      })
      .from(formTemplateVersions)
      .where(
        sql`${formTemplateVersions.templateId} = ${a.form_template_ref}
            and ${formTemplateVersions.version} = ${a.form_template_version}`,
      )
      .limit(1);
    if (!version) continue;
    const parsedSchema = parseFormSchema(version.schema);
    // A stored schema that no longer parses is a practice-side data problem;
    // skipping it keeps the rest of the patient's forms fillable rather than
    // failing the whole page.
    if (!parsedSchema.success) continue;
    const schema = parsedSchema.data;
    // Signed only at the cabinet (Law 46/2003): named on the page, not fillable here.
    if (a.in_office_only) {
      inOffice.push(schema.title);
      continue;
    }
    resolved.push({
      assignmentId: a.id,
      templateName: schema.title,
      templateVersionId: version.id,
      isConsent: a.is_consent,
      required: a.required,
      schema,
    });
  }

  // Who fills and who signs (#40, #46), in one read. Unreadable: the page
  // says to try again rather than open without the declaration a minor's
  // consent needs.
  let who: Awaited<ReturnType<typeof readWhoFills>>;
  try {
    who = await readWhoFills(row.practice_id, row.patient_id);
  } catch (err) {
    console.error("[invitation] reading who fills the forms failed:", err instanceof Error ? err.message : err);
    return { reason: "unavailable" };
  }

  return {
    practiceId: row.practice_id,
    practiceName: practice.name,
    patientId: row.patient_id,
    appointmentRef: row.appointment_ref,
    assignments: resolved,
    inOffice,
    forChild: who.forChild,
    guardianDeclaration: guardianDeclaration(who.signer),
  };
}

export type LinkSubmitResult =
  | { ok: true; remaining: number }
  | {
      ok: false;
      reason: InvitationFailure["reason"] | "validation" | "duplicate" | "in_office_only" | "guardian_declaration";
    };

/**
 * Answer one assigned form from the link.
 *
 * The assignment is flipped to completed in the SAME audited context as the
 * answers, and a consent assignment additionally writes tier2.consents — the
 * record that actually matters legally. `form_assignment_completion_is_attributed`
 * requires completed_at + completed_by + channel together, so all three are set.
 */
export async function submitViaLink(
  token: string,
  assignmentId: string,
  values: unknown,
  /** The Aparținător ticked the declaration (#46): required on a minor's consent. */
  opts: { guardianDeclared?: boolean } = {},
): Promise<LinkSubmitResult> {
  const row = await loadInvitation(token);
  if ("reason" in row) return { ok: false, reason: row.reason };
  if (!row.patient_id) return { ok: false, reason: "invalid" };

  const assignment = await runWithAuditedSystemContext(
    row.practice_id,
    {
      action: "form_assignment.read",
      resourceTable: "tier2.form_assignment",
      patientId: row.patient_id,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id, appointment_ref, form_template_ref, form_template_version,
               is_consent, in_office_only, status
        from tier2.form_assignment
        where id = ${assignmentId}
          and patient_id = ${row.patient_id}
          and practice_id = ${row.practice_id}
        limit 1
      `)) as unknown as {
        id: string;
        appointment_ref: string | null;
        form_template_ref: string;
        form_template_version: number;
        is_consent: boolean;
        in_office_only: boolean;
        status: string;
      }[],
  );

  const target = assignment[0];
  // Not this patient's assignment, or not this practice's — same answer as a
  // bad token, so nothing about another record leaks.
  if (!target) return { ok: false, reason: "invalid" };
  if (target.in_office_only) return { ok: false, reason: "in_office_only" };
  if (target.status === "completed") return { ok: false, reason: "duplicate" };
  // intake_responses.appointment_ref is NOT NULL while an assignment's is
  // nullable. Refuse rather than relax the column: an answer that belongs to no
  // encounter has nowhere in the record to hang.
  if (!target.appointment_ref) return { ok: false, reason: "invalid" };

  const [version] = await db1
    .select({ id: formTemplateVersions.id, schema: formTemplateVersions.schema })
    .from(formTemplateVersions)
    .where(
      sql`${formTemplateVersions.templateId} = ${target.form_template_ref}
          and ${formTemplateVersions.version} = ${target.form_template_version}`,
    )
    .limit(1);
  if (!version) return { ok: false, reason: "invalid" };
  const parsedSchema = parseFormSchema(version.schema);
  if (!parsedSchema.success) return { ok: false, reason: "invalid" };
  const schema = parsedSchema.data;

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
  const consentKind = target.is_consent
    ? await consentKindForTemplate(target.form_template_ref)
    : null;
  if (target.is_consent && !consentKind) {
    console.error(
      `[invitation] assignment ${target.id} is a consent but its template ` +
        `${target.form_template_ref} has no known starter key — refusing to ` +
        "record an unclassifiable consent",
    );
    return { ok: false, reason: "invalid" };
  }

  // Who signs (#46), from the record: a minor's Aparținător signs a consent
  // only after the declaration. An unreadable record refuses a CONSENT (a
  // legal record is never attributed by guess) and lets anything else through
  // as the patient's.
  let signer: ConsentSigner;
  try {
    signer = (await readWhoFills(row.practice_id, row.patient_id)).signer;
  } catch (err) {
    console.error("[invitation] reading who signs failed:", err instanceof Error ? err.message : err);
    if (target.is_consent) return { ok: false, reason: "unavailable" };
    signer = { signedBy: "patient" };
  }
  if (target.is_consent && signer.signedBy === "guardian" && !opts.guardianDeclared) {
    return { ok: false, reason: "guardian_declaration" };
  }

  const persisted = await persistSubmission({
    practiceId: row.practice_id,
    patientId: row.patient_id,
    physicianId: appt?.physicianId ?? null,
    appointmentRef: target.appointment_ref,
    assignmentRef: target.id,
    templateVersionId: version.id,
    schema,
    values,
    context: { kind: "link", refId: target.id },
  });
  if (!persisted.ok) return { ok: false, reason: persisted.reason };

  // Narrowed above by the early return; hoisted because TypeScript cannot carry
  // that narrowing into the transaction closure.
  const patientId = row.patient_id;
  // A minor's forms are filled by the Aparținător (#40): the server says so,
  // the browser never claims it.
  const completedBy = signer.signedBy;
  const remaining = await runWithAuditedSystemContext(
    row.practice_id,
    {
      action: "form_assignment.write",
      resourceTable: "tier2.form_assignment",
      patientId: row.patient_id,
      resourceId: target.id,
    },
    async (tx) => {
      await tx.execute(sql`
        update tier2.form_assignment
        set status = 'completed', completed_at = now(),
            completed_by = ${completedBy}, channel = 'link', updated_at = now()
        where id = ${target.id}
      `);

      // The consent RECORD, not just the answered form. tier2.consents is what
      // the capture gate, the reports and any audit read — an assignment marked
      // completed with no consent row would look done and mean nothing.
      if (target.is_consent && consentKind) {
        await recordConsent(tx, {
          patientId,
          practiceId: row.practice_id,
          kind: consentKind,
          formTemplateVersionId: version.id,
          documentVersion: String(target.form_template_version),
          method: "link",
          signer,
        });
      }

      const left = (await tx.execute(sql`
        select count(*)::int as n from tier2.form_assignment
        where patient_id = ${row.patient_id} and practice_id = ${row.practice_id}
          and status in ('pending', 'in_progress') and not in_office_only
          and (${row.appointment_ref}::uuid is null or appointment_ref = ${row.appointment_ref}::uuid)
      `)) as unknown as { n: number }[];
      const n = left[0]?.n ?? 0;
      if (n === 0) {
        await tx.execute(sql`
          update tier2.patient_invitation
          set status = 'completed', updated_at = now() where id = ${row.id}
        `);
      }
      return n;
    },
  );

  return { ok: true, remaining };
}

