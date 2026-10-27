"use server";


import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";

import { CONSENT_KINDS, type ConsentKind } from "@/features/patients/consent";
import { CONSENT_TEMPLATES } from "@/features/onboarding/rules";
import { canClinical, canSchedule } from "@/lib/auth/capabilities";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions } from "@/lib/db/tier1/schema";
import {
  runWithAuditedPracticeContext,
  runWithPracticeContext,
  type Tier2Tx,
} from "@/lib/db/session";
import { phoneSearchPrefixes } from "@/lib/phone";
import { newPatientSchema, personFrom, type NewPatientInput } from "@/features/patients/newPatientSchema";
import { registerPatient, type MatchedBy, type PatientCandidate } from "@/features/patients/server/identity";
import { readConsentSigner } from "@/features/patients/server/messageSubject";
import { ownPatientPredicate } from "@/features/patients/server/own-patients";

// Patients server actions (TASK-032, PRD § API + FR-007). All tier2 access
// goes through the audited session helper — RLS scopes rows to the
// caller's practice (patients via the linkage rule), and every action
// writes audit.access_log before touching PHI. Per PRD § API Design
// Philosophy: Zod-validate → resolve member → authorize role → execute;
// failures return { ok:false, error:{ code, message } }, never thrown.
//
// Roles: physicians AND assistants — FR-007 makes in-office consent
// capture explicitly an "assistant or physician flow", and assistants
// register patients for scheduling. Admins have no clinical surface
// (PRD § role matrix). Clinical CONTENT stays physician-only via RLS
// regardless of what this file does.

export type ActionErrorCode = "FORBIDDEN" | "VALIDATION" | "CONFLICT" | "GONE";
export type ActionFailure = {
  ok: false;
  error: { code: ActionErrorCode; message: string };
};

function fail(code: ActionErrorCode, message: string): ActionFailure {
  return { ok: false, error: { code, message } };
}

const FORBIDDEN = fail(
  "FORBIDDEN",
  "Rolul dumneavoastră nu are acces la pacienți.",
);

async function requirePatientAccess(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return canClinical(ctx) ? ctx : null;
}

// The list and Datele de identitate are open to every working member (spec
// #1, D18–D19: any role, or an admin); clinical reads keep
// requirePatientAccess.
async function requireIdentityAccess(): Promise<PracticeContext | null> {
  const ctx = await getPracticeContext();
  return canSchedule(ctx) ? ctx : null;
}


// ---------------------------------------------------------------------------
// list
// ---------------------------------------------------------------------------

// Page-based (offset) rather than keyset: the table exposes "page 3 of 7" and
// a Back control, which a forward-only cursor cannot answer. A practice's
// patient list is thousands of rows at most, so the offset scan is cheap; the
// keyset cursor would only start paying off at a scale this table will not
// reach.
// Not exported: a "use server" module may only export async functions, and
// callers get the effective size back on the result anyway.
const PATIENTS_PAGE_SIZE = 25;

const listSchema = z.object({
  q: z.string().trim().max(80).optional(),
  page: z.number().int().min(1).max(10_000).optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
  /** Only the patients with an open Posibil duplicat (D14). */
  duplicates: z.boolean().optional(),
  /** «Lipsește emailul» (#75): no email, and not marked «Fără email». */
  missingEmail: z.boolean().optional(),
  /** «Pacienții mei» (#130): a Medic's own patients (own-patients.ts). Ignored for anyone else. */
  mine: z.boolean().optional(),
});

export type PatientRow = {
  id: string;
  firstName: string | null;
  familyName: string | null;
  fullName: string;
  phone: string | null;
  email: string | null;
  /** «Fără email» (#75): why the patient has none. */
  noEmailReason: string | null;
  cnp: string | null;
  dateOfBirth: string | null;
  createdAt: string;
  /** In an open Posibil duplicat pair. */
  possibleDuplicate: boolean;
};

export async function listPatients(params: z.infer<typeof listSchema> = {}) {
  const parsed = listSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");
  const ctx = await requireIdentityAccess();
  if (!ctx) return FORBIDDEN;

  const { q } = parsed.data;
  const pageSize = parsed.data.pageSize ?? PATIENTS_PAGE_SIZE;
  const page = parsed.data.page ?? 1;
  const offset = (page - 1) * pageSize;
  // Read before the tier2 transaction: half the rule lives in tier1.
  const mine =
    parsed.data.mine && ctx.clinicalRole === "physician"
      ? await ownPatientPredicate(ctx, sql`tier2.patients.id`)
      : null;

  const result = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) => {
      // Escape LIKE metacharacters — a literal "%" in the query must not
      // become a wildcard (parameterization already rules out injection).
      const escapeLike = (v: string) => v.replace(/[\\%_]/g, (m) => "\\" + m);
      const escaped = q ? escapeLike(q) : "";
      // Every column the table shows is searchable — a receptionist reading a
      // CNP off an ID card or an email off a referral finds the row without
      // knowing which field it is. full_name covers both name parts (it is
      // derived from them), so matching it also matches "Ion Popescu" typed
      // whole. Phone stays a prefix match: substring matching a phone column
      // makes every 3-digit query return half the practice.
      // A phone typed in any spelling ("0722…", "+40 722…") is searched under
      // every spelling a record may hold (lib/phone).
      const phonePrefixes = q ? (phoneSearchPrefixes(q) ?? [q]) : [];
      const phoneMatch = sql.join(
        phonePrefixes.map((p) => sql`phone like ${escapeLike(p) + "%"}`),
        sql` or `,
      );
      const textFilter = q
        ? sql`and (full_name ilike ${"%" + escaped + "%"}
                   or email ilike ${"%" + escaped + "%"}
                   or cnp like ${escaped + "%"}
                   or ${phoneMatch})`
        : sql``;
      const flagged = sql`exists (
        select 1 from tier2.patient_duplicates d
        where d.status = 'open' and (d.patient_a = tier2.patients.id or d.patient_b = tier2.patients.id)
      )`;
      // Nothing is filled in for these: Recepția asks the patient (#75).
      const missingEmail = sql`message_email is null and no_email_reason is null`;
      const filter = sql`${textFilter}
        ${parsed.data.duplicates ? sql`and ${flagged}` : sql``}
        ${parsed.data.missingEmail ? sql`and ${missingEmail}` : sql``}
        ${mine ? sql`and ${mine}` : sql``}`;
      // Count and page in the same transaction so the footer's total can
      // never disagree with the rows shown beside it.
      const totals = (await tx.execute(sql`
        select count(*)::int as total from tier2.patients where true ${filter}
      `)) as unknown as { total: number }[];
      const rows = (await tx.execute(sql`
        select id, first_name, family_name, full_name, phone, email, no_email_reason, cnp,
               date_of_birth::text as date_of_birth, created_at,
               ${flagged} as possible_duplicate
        from tier2.patients
        where true ${filter}
        order by full_name, id
        limit ${pageSize} offset ${offset}
      `)) as unknown as {
        id: string;
        first_name: string | null;
        family_name: string | null;
        full_name: string;
        phone: string | null;
        email: string | null;
        no_email_reason: string | null;
        cnp: string | null;
        date_of_birth: string | null;
        created_at: string;
        possible_duplicate: boolean;
      }[];
      return { total: totals[0]?.total ?? 0, rows };
    },
  );

  return {
    ok: true as const,
    data: {
      total: result.total,
      page,
      pageSize,
      patients: result.rows.map(
        (r): PatientRow => ({
          id: r.id,
          firstName: r.first_name,
          familyName: r.family_name,
          fullName: r.full_name,
          phone: r.phone,
          email: r.email,
          noEmailReason: r.no_email_reason,
          cnp: r.cnp,
          dateOfBirth: r.date_of_birth,
          createdAt: String(r.created_at),
          possibleDuplicate: r.possible_duplicate,
        }),
      ),
    },
  };
}

// ---------------------------------------------------------------------------
// get — record shell: demographics + consents + visit timeline entries
// ---------------------------------------------------------------------------

export type ConsentRow = {
  id: string;
  kind: ConsentKind;
  grantedAt: string;
  revokedAt: string | null;
  method: string;
  formTemplateVersionId: string | null;
};

export type VisitTimelineRow = {
  id: string;
  physicianId: string;
  status: string;
  startedAt: string | null;
  endedAt: string | null;
  createdAt: string;
};

export async function getPatient(params: { id: string }) {
  if (!z.uuid().safeParse(params.id).success) {
    return fail("VALIDATION", "Identificator invalid.");
  }
  const ctx = await requireIdentityAccess();
  if (!ctx) return FORBIDDEN;
  // Consents and the consultation timeline are part of the clinical side:
  // a member without a clinical role (Recepția, an admin without a role)
  // gets the identity only.
  const clinical = canClinical(ctx);

  const data = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "patient.read",
      patientId: params.id,
      resourceTable: "tier2.patients",
      resourceId: params.id,
    },
    async (tx: Tier2Tx) => {
      const patients = (await tx.execute(sql`
        select id, first_name, family_name, full_name, phone, email, no_email_reason, cnp,
               date_of_birth::text as date_of_birth, created_at, legal_guardian
        from tier2.patients where id = ${params.id}
      `)) as unknown as {
        id: string;
        first_name: string | null;
        family_name: string | null;
        full_name: string;
        phone: string | null;
        email: string | null;
        no_email_reason: string | null;
        cnp: string | null;
        date_of_birth: string | null;
        created_at: string;
        legal_guardian: { name: string | null; relation: string; phone: string; email?: string | null } | null;
      }[];
      if (patients.length === 0) return null;

      const consents = (clinical
        ? await tx.execute(sql`
            select id, kind, granted_at, revoked_at, method, form_template_version_id
            from tier2.consents where patient_id = ${params.id}
            order by granted_at desc
          `)
        : []) as unknown as {
        id: string;
        kind: ConsentKind;
        granted_at: string;
        revoked_at: string | null;
        method: string;
        form_template_version_id: string | null;
      }[];

      const visits = (clinical
        ? await tx.execute(sql`
            select id, physician_id, status, started_at, ended_at, created_at
            from tier2.visits where patient_id = ${params.id}
            order by created_at desc
            limit 100
          `)
        : []) as unknown as {
        id: string;
        physician_id: string;
        status: string;
        started_at: string | null;
        ended_at: string | null;
        created_at: string;
      }[];

      return { patient: patients[0], consents, visits };
    },
  );

  if (!data) {
    return fail("GONE", "Pacientul nu există sau nu este legat de cabinet.");
  }

  return {
    ok: true as const,
    data: {
      patient: {
        id: data.patient.id,
        firstName: data.patient.first_name,
        familyName: data.patient.family_name,
        fullName: data.patient.full_name,
        phone: data.patient.phone,
        email: data.patient.email,
        /** «Fără email» (#75): why the patient has none. */
        noEmailReason: data.patient.no_email_reason,
        cnp: data.patient.cnp,
        dateOfBirth: data.patient.date_of_birth,
        createdAt: String(data.patient.created_at),
        /** A minor's Aparținător (spec #1, D10). */
        legalGuardian: data.patient.legal_guardian,
      },
      consents: data.consents.map(
        (c): ConsentRow => ({
          id: c.id,
          kind: c.kind,
          grantedAt: String(c.granted_at),
          revokedAt: c.revoked_at ? String(c.revoked_at) : null,
          method: c.method,
          formTemplateVersionId: c.form_template_version_id,
        }),
      ),
      visits: data.visits.map(
        (v): VisitTimelineRow => ({
          id: v.id,
          physicianId: v.physician_id,
          status: v.status,
          startedAt: v.started_at ? String(v.started_at) : null,
          endedAt: v.ended_at ? String(v.ended_at) : null,
          createdAt: String(v.created_at),
        }),
      ),
    },
  };
}

// ---------------------------------------------------------------------------
// create
// ---------------------------------------------------------------------------

// «Pacient nou» (spec #1, D5–D6): the booking dialog's form (newPatientSchema)
// through Potrivirea pacientului: a patient the cabinet already has is
// offered, never duplicated.
export type CreatePatientFailure =
  | ActionFailure
  /** Already a patient here: open their record instead. */
  | {
      ok: false;
      error: {
        code: "EXISTS";
        message: string;
        patient: PatientCandidate;
        matchedBy: MatchedBy;
      };
    }
  /** The phone belongs to someone else: the person chooses. */
  | { ok: false; error: { code: "CONFIRM_PATIENT"; message: string; candidates: PatientCandidate[] } };

export async function createPatient(
  input: NewPatientInput,
): Promise<{ ok: true; data: { id: string } } | CreatePatientFailure> {
  const parsed = newPatientSchema.safeParse(input);
  if (!parsed.success) {
    return fail("VALIDATION", parsed.error.issues[0]?.message ?? "Date invalide.");
  }
  // Every working member creates patients, Recepția included (D18).
  const ctx = await requireIdentityAccess();
  if (!ctx) return FORBIDDEN;

  const result = await registerPatient(ctx, personFrom(parsed.data), {
    whenUnsure: "ask",
    confirmedNew: parsed.data.confirmedNew,
  });
  switch (result.kind) {
    case "invalid":
      return fail("VALIDATION", result.message);
    case "existing":
      return {
        ok: false,
        error: {
          code: "EXISTS",
          message:
            result.matchedBy === "cnp"
              ? `Acest CNP este al pacientului ${result.patient.fullName}.`
              : `${result.patient.fullName} este deja pacient al cabinetului.`,
          patient: result.patient,
          matchedBy: result.matchedBy,
        },
      };
    case "ask":
      return { ok: false, error: { code: "CONFIRM_PATIENT", message: result.message, candidates: result.candidates } };
    case "created":
      return { ok: true, data: { id: result.id } };
  }
}

// ---------------------------------------------------------------------------
// consents (FR-007) — grant is idempotent per active (patient, kind);
// revoke stamps revoked_at (history is never deleted).
// ---------------------------------------------------------------------------

const grantSchema = z.object({
  patientId: z.uuid(),
  kind: z.enum(CONSENT_KINDS),
  formTemplateVersionId: z.uuid().nullable().optional(),
  /** How the patient agreed: a signed sheet or out loud (0101). */
  method: z.enum(["paper", "verbal"]).optional(),
});

// Art. 9(2)(a) for health data, Art. 6(1)(a) otherwise — as on the link (consent-record.ts).
const legalBasisFor = (kind: string) => (kind === "gdpr_health_data" ? "art_9_2_a" : "art_6_1_a");

/**
 * The patient agreed at the cabinet: close the matching consent forms the
 * cabinet was still waiting for, so readiness, the profile and the next
 * invitation stop asking. completed_by is who agreed — the patient, or a
 * minor's Aparținător (#46) — the cabinet recorded how (channel paper / verbal).
 */
async function closeConsentForms(
  ctx: PracticeContext,
  patientId: string,
  kind: ConsentKind,
  method: "paper" | "verbal" | "in_office",
  signedBy: "patient" | "guardian",
) {
  const starterKey = CONSENT_TEMPLATES[kind];
  if (!starterKey) return;
  const templates = await db1
    .select({ id: formTemplates.id })
    .from(formTemplates)
    .where(and(eq(formTemplates.practiceId, ctx.practiceId), eq(formTemplates.sourceStarterKey, starterKey)));
  if (templates.length === 0) return;
  const channel = method === "in_office" ? "paper" : method;
  await runWithAuditedPracticeContext(
    ctx,
    { action: "form_assignment.write", patientId, resourceTable: "tier2.form_assignment" },
    (tx) =>
      tx.execute(sql`
        update tier2.form_assignment
        set status = 'completed', completed_at = now(), completed_by = ${signedBy},
            channel = ${channel}, updated_at = now()
        where patient_id = ${patientId}
          and practice_id = ${ctx.practiceId}
          and is_consent
          and status in ('pending', 'in_progress')
          and form_template_ref in (${sql.join(templates.map((t) => sql`${t.id}::uuid`), sql`, `)})
      `),
  );
}

export async function grantConsent(input: z.infer<typeof grantSchema>) {
  const parsed = grantSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePatientAccess();
  if (!ctx) return FORBIDDEN;

  const { patientId, kind } = parsed.data;
  const versionId = parsed.data.formTemplateVersionId ?? null;
  const method = parsed.data.method ?? "in_office";

  // The version id lands on a LEGAL record ("which text the patient agreed
  // to", FR-007) and Server Functions are directly POSTable — never trust
  // it: it must be a PUBLISHED version of THIS practice's consent template.
  if (versionId) {
    const valid = await db1
      .select({ id: formTemplateVersions.id })
      .from(formTemplateVersions)
      .innerJoin(
        formTemplates,
        eq(formTemplates.id, formTemplateVersions.templateId),
      )
      .where(
        and(
          eq(formTemplateVersions.id, versionId),
          eq(formTemplates.practiceId, ctx.practiceId),
          eq(formTemplates.kind, "consent"),
          isNotNull(formTemplateVersions.publishedAt),
        ),
      )
      .limit(1);
    if (valid.length === 0) {
      return fail(
        "VALIDATION",
        "Textul de consimțământ nu este un formular publicat al cabinetului.",
      );
    }
  }

  const classify = (err: unknown): "rls" | "duplicate" | null => {
    for (let e: unknown = err; e instanceof Error; e = e.cause) {
      if (e.message.includes("row-level security")) return "rls";
      if (e.message.includes("consents_active_kind_unique")) return "duplicate";
    }
    return null;
  };

  const audit = {
    action: "consent.write" as const,
    patientId,
    resourceTable: "tier2.consents",
  };

  // Who signed (#46): a minor's Aparținător, in their name, or the patient.
  // Unreadable: refused, never recorded by guess.
  const signer = await readConsentSigner(ctx.practiceId, patientId, ctx).catch((err: unknown) => {
    console.error("[consent] reading who signs failed:", err instanceof Error ? err.message : err);
    return null;
  });
  if (!signer) return fail("GONE", "Nu am putut citi fișa pacientului. Reîncercați peste câteva momente.");
  const guardian = signer.signedBy === "guardian" ? signer : null;
  try {
    const inserted = await runWithAuditedPracticeContext(ctx, audit, async (tx) => {
      const rows = (await tx.execute(sql`
        insert into tier2.consents
          (patient_id, practice_id, kind, granted_at, method, form_template_version_id,
           legal_basis, collected_by, signed_by, signer_name, signer_relation)
        values (${patientId}, ${ctx.practiceId}, ${kind}, now(), ${method}, ${versionId},
                ${legalBasisFor(kind)}, ${ctx.memberId || null},
                ${signer.signedBy}, ${guardian?.name ?? null}, ${guardian?.relation ?? null})
        returning id
      `)) as unknown as { id: string }[];
      return rows[0];
    });
    await closeConsentForms(ctx, patientId, kind, method, signer.signedBy).catch((err) =>
      console.error("[consent] closing the consent forms failed:", err instanceof Error ? err.message : err),
    );
    return { ok: true as const, data: { id: inserted.id, existing: false } };
  } catch (err) {
    const kind_ = classify(err);
    if (kind_ === "rls") {
      // Patients not visible to this practice are indistinguishable from
      // nonexistent ones — no existence oracle.
      return fail("GONE", "Pacientul nu există sau nu este legat de cabinet.");
    }
    if (kind_ === "duplicate") {
      // Idempotency backstop: the partial unique index (0011) makes the
      // concurrent double-grant lose — return the surviving active row.
      // The operation was already audit-logged above.
      const active = await runWithPracticeContext(ctx, async (tx) =>
        (await tx.execute(sql`
          select id from tier2.consents
          where patient_id = ${patientId} and kind = ${kind}
            and revoked_at is null
          limit 1
        `)) as unknown as { id: string }[],
      );
      if (active.length > 0) {
        await closeConsentForms(ctx, patientId, kind, method, signer.signedBy).catch(() => undefined);
        return { ok: true as const, data: { id: active[0].id, existing: true } };
      }
    }
    throw err;
  }
}

const revokeSchema = z.object({ consentId: z.uuid(), patientId: z.uuid() });

export async function revokeConsent(input: z.infer<typeof revokeSchema>) {
  const parsed = revokeSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePatientAccess();
  if (!ctx) return FORBIDDEN;

  const updated = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "consent.write",
      patientId: parsed.data.patientId,
      resourceTable: "tier2.consents",
      resourceId: parsed.data.consentId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.consents set revoked_at = now()
        where id = ${parsed.data.consentId}
          and patient_id = ${parsed.data.patientId}
          and revoked_at is null
        returning id, patient_id
      `)) as unknown as { id: string; patient_id: string }[],
  );

  if (updated.length === 0) {
    return fail("GONE", "Consimțământul nu există sau este deja revocat.");
  }
  return { ok: true as const, data: { id: updated[0].id } };
}

// ---------------------------------------------------------------------------
// published consent templates (tier1) — the dialog stores WHICH text the
// patient agreed to (consents.form_template_version_id, FR-007).
// ---------------------------------------------------------------------------

export type ConsentTemplateOption = {
  templateId: string;
  versionId: string;
  name: string;
  version: number;
};

export async function listPublishedConsentTemplates() {
  const ctx = await requirePatientAccess();
  if (!ctx) return FORBIDDEN;

  const rows = await db1
    .select({
      templateId: formTemplates.id,
      versionId: formTemplateVersions.id,
      name: formTemplates.name,
      version: formTemplates.currentVersion,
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
        eq(formTemplates.practiceId, ctx.practiceId),
        eq(formTemplates.kind, "consent"),
        gt(formTemplates.currentVersion, 0),
      ),
    )
    .orderBy(formTemplates.name);

  return {
    ok: true as const,
    data: { templates: rows as ConsentTemplateOption[] },
  };
}
