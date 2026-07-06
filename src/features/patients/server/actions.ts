"use server";

import { randomUUID } from "node:crypto";

import { and, eq, gt, isNotNull, sql } from "drizzle-orm";
import { z } from "zod";

import { isValidCnp } from "@/features/patients/cnp";
import { CONSENT_KINDS, type ConsentKind } from "@/features/patients/consent";
import { getPracticeContext, type PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions } from "@/lib/db/tier1/schema";
import {
  runWithAuditedPracticeContext,
  runWithPracticeContext,
  type Tier2Tx,
} from "@/lib/db/session";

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
  return ctx.memberRole === "physician" || ctx.memberRole === "assistant"
    ? ctx
    : null;
}


// ---------------------------------------------------------------------------
// list
// ---------------------------------------------------------------------------

const listSchema = z.object({
  q: z.string().trim().max(80).optional(),
  cursor: z.object({ fullName: z.string(), id: z.uuid() }).optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

export type PatientRow = {
  id: string;
  fullName: string;
  phone: string | null;
  dateOfBirth: string | null;
  createdAt: string;
};

export async function listPatients(params: z.infer<typeof listSchema> = {}) {
  const parsed = listSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");
  const ctx = await requirePatientAccess();
  if (!ctx) return FORBIDDEN;

  const { q, cursor } = parsed.data;
  const limit = parsed.data.limit ?? 50;

  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) => {
      // Escape LIKE metacharacters — a literal "%" in the query must not
      // become a wildcard (parameterization already rules out injection).
      const escaped = q ? q.replace(/[\\%_]/g, (m) => "\\" + m) : "";
      const filter = q
        ? sql`and (full_name ilike ${"%" + escaped + "%"} or phone like ${escaped + "%"})`
        : sql``;
      const after = cursor
        ? sql`and (full_name, id) > (${cursor.fullName}, ${cursor.id}::uuid)`
        : sql``;
      return (await tx.execute(sql`
        select id, full_name, phone, date_of_birth::text as date_of_birth,
               created_at
        from tier2.patients
        where true ${filter} ${after}
        order by full_name, id
        limit ${limit + 1}
      `)) as unknown as {
        id: string;
        full_name: string;
        phone: string | null;
        date_of_birth: string | null;
        created_at: string;
      }[];
    },
  );

  const page = rows.slice(0, limit);
  const nextCursor =
    rows.length > limit
      ? { fullName: page[page.length - 1].full_name, id: page[page.length - 1].id }
      : null;

  return {
    ok: true as const,
    data: {
      patients: page.map(
        (r): PatientRow => ({
          id: r.id,
          fullName: r.full_name,
          phone: r.phone,
          dateOfBirth: r.date_of_birth,
          createdAt: String(r.created_at),
        }),
      ),
      nextCursor,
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
  const ctx = await requirePatientAccess();
  if (!ctx) return FORBIDDEN;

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
        select id, full_name, phone, email, cnp, date_of_birth::text as date_of_birth,
               created_at
        from tier2.patients where id = ${params.id}
      `)) as unknown as {
        id: string;
        full_name: string;
        phone: string | null;
        email: string | null;
        cnp: string | null;
        date_of_birth: string | null;
        created_at: string;
      }[];
      if (patients.length === 0) return null;

      const consents = (await tx.execute(sql`
        select id, kind, granted_at, revoked_at, method, form_template_version_id
        from tier2.consents where patient_id = ${params.id}
        order by granted_at desc
      `)) as unknown as {
        id: string;
        kind: ConsentKind;
        granted_at: string;
        revoked_at: string | null;
        method: string;
        form_template_version_id: string | null;
      }[];

      const visits = (await tx.execute(sql`
        select id, physician_id, status, started_at, ended_at, created_at
        from tier2.visits where patient_id = ${params.id}
        order by created_at desc
        limit 100
      `)) as unknown as {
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
        fullName: data.patient.full_name,
        phone: data.patient.phone,
        email: data.patient.email,
        cnp: data.patient.cnp,
        dateOfBirth: data.patient.date_of_birth,
        createdAt: String(data.patient.created_at),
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

const createSchema = z.object({
  fullName: z.string().trim().min(2).max(255),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 ]{9,15}$/, "Telefon invalid.")
    .optional()
    .or(z.literal("")),
  email: z.email().optional().or(z.literal("")),
  cnp: z.string().trim().optional().or(z.literal("")),
  dateOfBirth: z.iso.date().optional().or(z.literal("")),
});

export async function createPatient(input: z.infer<typeof createSchema>) {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) {
    return fail(
      "VALIDATION",
      parsed.error.issues[0]?.message ?? "Date invalide.",
    );
  }
  const ctx = await requirePatientAccess();
  if (!ctx) return FORBIDDEN;

  const { fullName } = parsed.data;
  // Normalize to E.164 — phone_hash lookups (WhatsApp/voice, Phase 3)
  // assume one canonical form. RO national 07xx… → +407xx…; 00-prefix → +.
  let phone = parsed.data.phone ? parsed.data.phone.replace(/ /g, "") : null;
  if (phone) {
    if (phone.startsWith("00")) phone = "+" + phone.slice(2);
    else if (/^0\d{9}$/.test(phone)) phone = "+4" + phone;
  }
  const email = parsed.data.email || null;
  const cnp = parsed.data.cnp || null;
  const dateOfBirth = parsed.data.dateOfBirth || null;

  if (cnp && !isValidCnp(cnp)) {
    return fail("VALIDATION", "CNP invalid (suma de control nu corespunde).");
  }

  // App-side id: INSERT..RETURNING on patients passes RLS via the registrar
  // clause, but an explicit id keeps the insert + linkage pattern uniform.
  const id = randomUUID();
  await runWithAuditedPracticeContext(
    ctx,
    {
      action: "patient.write",
      patientId: id,
      resourceTable: "tier2.patients",
      resourceId: id,
    },
    (tx) =>
      tx.execute(sql`
        insert into tier2.patients
          (id, full_name, phone, email, cnp, date_of_birth, created_by_practice_id)
        values (${id}, ${fullName}, ${phone}, ${email}, ${cnp},
                ${dateOfBirth}, ${ctx.practiceId})
      `),
  );

  return { ok: true as const, data: { id } };
}

// ---------------------------------------------------------------------------
// consents (FR-007) — grant is idempotent per active (patient, kind);
// revoke stamps revoked_at (history is never deleted).
// ---------------------------------------------------------------------------

const grantSchema = z.object({
  patientId: z.uuid(),
  kind: z.enum(CONSENT_KINDS),
  formTemplateVersionId: z.uuid().nullable().optional(),
});

export async function grantConsent(input: z.infer<typeof grantSchema>) {
  const parsed = grantSchema.safeParse(input);
  if (!parsed.success) return fail("VALIDATION", "Date invalide.");
  const ctx = await requirePatientAccess();
  if (!ctx) return FORBIDDEN;

  const { patientId, kind } = parsed.data;
  const versionId = parsed.data.formTemplateVersionId ?? null;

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

  try {
    const inserted = await runWithAuditedPracticeContext(ctx, audit, async (tx) => {
      const rows = (await tx.execute(sql`
        insert into tier2.consents
          (patient_id, practice_id, kind, granted_at, method, form_template_version_id)
        values (${patientId}, ${ctx.practiceId}, ${kind}, now(), 'in_office', ${versionId})
        returning id
      `)) as unknown as { id: string }[];
      return rows[0];
    });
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
