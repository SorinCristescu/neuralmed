import "server-only";

import { and, eq, inArray } from "drizzle-orm";
import { sql } from "drizzle-orm";

import { runClaude } from "@/lib/ai/client";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  icd10Codes,
} from "@/lib/db/tier1/schema";
import { parseFormSchema } from "@/features/forms/schema";

// Referral letters (TASK-088, first v2 feature per vision § Out of Scope).
// The 🔴 contract, identical to notes: the model DRAFTS prose, the
// physician edits and explicitly confirms; nothing is a letter until
// confirmed. PHI discipline: the model sees ONLY the confirmed note's
// field labels+values and nomenclature diagnoses (downstream of the
// redaction gate → source 'tier2_redacted'); the patient's identity is
// merged into the PDF AFTER the model, from tier2 directly.

export type ReferralFailure = {
  code: "GONE" | "VALIDATION" | "CONFLICT";
  message: string;
};

const failure = (code: ReferralFailure["code"], message: string) =>
  ({ ok: false as const, error: { code, message } });

const REFERRAL_SYSTEM =
  "Ești un medic român care redactează o scrisoare de trimitere concisă și " +
  "profesională către un coleg specialist. Folosește EXCLUSIV informațiile " +
  "clinice furnizate — nu inventa constatări, valori sau antecedente. Nu " +
  "include numele pacientului sau date de identificare (se adaugă ulterior " +
  "pe antet). Structura: motivul trimiterii, constatări relevante, " +
  "diagnostic (codurile date), tratament actual, întrebarea/solicitarea " +
  "către specialist. Ton sobru, fără formule de marketing. Răspunde DOAR cu " +
  "textul scrisorii, în română.";

type NoteRow = {
  note_id: string;
  visit_id: string;
  patient_id: string;
  fields: Record<string, unknown>;
  icd10_codes: string[];
  template_version_id: string;
};

async function loadOwnConfirmedNote(
  ctx: PracticeContext,
  visitId: string,
): Promise<NoteRow | null> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "note.read", resourceTable: "tier2.notes", resourceId: visitId },
    async (tx) =>
      (await tx.execute(sql`
        select n.id as note_id, n.visit_id, n.patient_id, n.fields,
               n.icd10_codes, n.template_version_id
        from tier2.notes n
        where n.visit_id = ${visitId}
          and n.practice_id = ${ctx.practiceId}
          and n.physician_id = ${ctx.memberId}
      `)) as unknown as NoteRow[],
  );
  return rows[0] ?? null;
}

// Labeled clinical content for the model — confirmed values only, ordered
// by the note's schema; no patient identity.
async function referralInput(
  ctx: PracticeContext,
  note: NoteRow,
): Promise<string> {
  const [ver] = await db1
    .select({ schema: formTemplateVersions.schema })
    .from(formTemplateVersions)
    .innerJoin(formTemplates, eq(formTemplates.id, formTemplateVersions.templateId))
    .where(
      and(
        eq(formTemplateVersions.id, note.template_version_id),
        eq(formTemplates.practiceId, ctx.practiceId),
      ),
    )
    .limit(1);
  const parsed = ver ? parseFormSchema(ver.schema) : null;

  const lines: string[] = [];
  if (parsed?.success) {
    for (const field of parsed.data.fields) {
      if (field.type === "section") continue;
      const value = note.fields[field.key];
      if (value === undefined || value === null || value === "") continue;
      const text = Array.isArray(value)
        ? value
            .map((v) =>
              typeof v === "object" && v !== null
                ? Object.values(v as Record<string, unknown>)
                    .filter((x) => typeof x === "string" && x)
                    .join(" ")
                : String(v),
            )
            .join("; ")
        : typeof value === "object"
          ? JSON.stringify(value)
          : String(value);
      if (text.trim()) lines.push(`${field.label}: ${text.trim()}`);
    }
  }

  if (note.icd10_codes.length > 0) {
    const labels = await db1
      .select({ code: icd10Codes.code, labelRo: icd10Codes.labelRo })
      .from(icd10Codes)
      .where(inArray(icd10Codes.code, note.icd10_codes));
    const byCode = new Map(labels.map((l) => [l.code, l.labelRo]));
    lines.push(
      `Diagnostic (ICD-10): ${note.icd10_codes
        .map((c) => `${c} — ${byCode.get(c) ?? c}`)
        .join("; ")}`,
    );
  }
  return lines.join("\n");
}

// Draft: model prose over the confirmed note → stored as a DRAFT row the
// physician edits before confirming.
export async function draftReferralForContext(
  ctx: PracticeContext,
  params: { visitId: string; recipient: string },
  deps: { runClaudeFn?: typeof runClaude } = {},
): Promise<
  | { ok: true; referralId: string; body: string }
  | { ok: false; error: ReferralFailure }
> {
  const runClaudeFn = deps.runClaudeFn ?? runClaude;
  const note = await loadOwnConfirmedNote(ctx, params.visitId);
  if (!note) {
    return failure("GONE", "Vizita nu are o notă confirmată a dumneavoastră.");
  }

  const input = await referralInput(ctx, note);
  if (!input.trim()) {
    return failure("CONFLICT", "Nota confirmată nu conține câmpuri completate.");
  }

  const response = await runClaudeFn({
    task: "referral",
    source: "tier2_redacted",
    practiceId: ctx.practiceId,
    system: REFERRAL_SYSTEM,
    messages: [
      {
        role: "user",
        content:
          `Destinatar: ${params.recipient}\n\nConținut clinic confirmat:\n${input}`,
      },
    ],
    maxTokens: 900,
  });
  const body = response.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();
  if (!body) return failure("CONFLICT", "Schița nu a putut fi generată — reîncercați.");

  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "referral.write",
      resourceTable: "tier2.referral_letters",
      resourceId: note.visit_id,
      patientId: note.patient_id,
    },
    async (tx) =>
      (await tx.execute(sql`
        insert into tier2.referral_letters
          (visit_id, note_id, practice_id, physician_id, patient_id,
           recipient, body)
        values (${note.visit_id}, ${note.note_id}, ${ctx.practiceId},
                ${ctx.memberId}, ${note.patient_id}, ${params.recipient}, ${body})
        returning id
      `)) as unknown as { id: string }[],
  );
  return { ok: true, referralId: rows[0].id, body };
}

// Confirm: the physician's EDITED text becomes the letter (🔴 — the model
// never publishes; the edited body overwrites the draft at confirm time).
export async function confirmReferralForContext(
  ctx: PracticeContext,
  params: { referralId: string; body: string; recipient: string },
): Promise<{ ok: true } | { ok: false; error: ReferralFailure }> {
  const body = params.body.trim();
  if (!body) return failure("VALIDATION", "Scrisoarea nu poate fi goală.");

  // The parafă is frozen on the letter at confirmation (0083, brief §6.5), so
  // a letter cannot be confirmed by a physician who has not entered one.
  const me = await db1.query.members.findFirst({
    where: (m, { eq: is }) => is(m.id, ctx.memberId),
    columns: { parafa: true },
  });
  const parafa = me?.parafa?.trim();
  if (!parafa) {
    return failure(
      "VALIDATION",
      "Completați codul de parafă în Profil → Date personale înainte de a confirma scrisoarea.",
    );
  }

  const updated = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "referral.write",
      resourceTable: "tier2.referral_letters",
      resourceId: params.referralId,
    },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.referral_letters
        set body = ${body}, recipient = ${params.recipient},
            status = 'confirmed', confirmed_at = now(),
            signer_parafa = ${parafa}
        where id = ${params.referralId}
          and physician_id = ${ctx.memberId}
          and status = 'draft'
        returning id
      `)) as unknown as { id: string }[],
  );
  if (updated.length === 0) {
    return failure("GONE", "Scrisoarea nu există, nu vă aparține sau e deja confirmată.");
  }
  return { ok: true };
}

export type ReferralView = {
  id: string;
  recipient: string;
  body: string;
  status: string;
  confirmedAt: string | null;
};

export async function listReferralsForContext(
  ctx: PracticeContext,
  params: { visitId: string },
): Promise<ReferralView[]> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "referral.read",
      resourceTable: "tier2.referral_letters",
      resourceId: params.visitId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id, recipient, body, status, confirmed_at
        from tier2.referral_letters
        where visit_id = ${params.visitId} and physician_id = ${ctx.memberId}
        order by created_at desc
      `)) as unknown as {
        id: string;
        recipient: string;
        body: string;
        status: string;
        confirmed_at: string | Date | null;
      }[],
  );
  return rows.map((r) => ({
    id: r.id,
    recipient: r.recipient,
    body: r.body,
    status: r.status,
    confirmedAt: r.confirmed_at ? new Date(r.confirmed_at).toISOString() : null,
  }));
}

// PDF data — identity merged HERE, post-model, for the letterhead.
export type ReferralPdfData = {
  practiceName: string;
  practiceAddress: string | null;
  physicianName: string;
  physicianSpecialty: string | null;
  /** Frozen at confirmation; the profile value only for letters confirmed before 0083. */
  parafa: string | null;
  patientName: string;
  recipient: string;
  body: string;
  confirmedAt: string;
};

/** Where the letter stands, beside its PDF data. */
export type ReferralPdfSource = {
  data: ReferralPdfData;
  status: "confirmed" | "issued";
  /** tier2.lab_documents id of the archived PDF, once issued. */
  documentId: string | null;
  patientId: string;
  visitId: string | null;
};

export async function getReferralForPdfForContext(
  ctx: PracticeContext,
  params: { referralId: string },
): Promise<
  ({ ok: true } & ReferralPdfSource) | { ok: false; error: ReferralFailure }
> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "referral.read",
      resourceTable: "tier2.referral_letters",
      resourceId: params.referralId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select r.recipient, r.body, r.confirmed_at, r.status, r.document_id,
               r.signer_parafa, r.patient_id, r.visit_id, p.full_name
        from tier2.referral_letters r
        join tier2.patients p on p.id = r.patient_id
        where r.id = ${params.referralId}
          and r.physician_id = ${ctx.memberId}
          and r.status in ('confirmed', 'issued')
      `)) as unknown as {
        recipient: string;
        body: string;
        confirmed_at: string | Date;
        status: "confirmed" | "issued";
        document_id: string | null;
        signer_parafa: string | null;
        patient_id: string;
        visit_id: string | null;
        full_name: string;
      }[],
  );
  if (rows.length === 0) {
    return failure("GONE", "Scrisoarea nu există sau nu este confirmată.");
  }
  const r = rows[0];

  const practice = await db1.query.practices.findFirst({
    where: (t, { eq: is }) => is(t.id, ctx.practiceId),
    columns: { name: true, addressLine: true, city: true, county: true },
  });
  const physician = await db1.query.members.findFirst({
    where: (m, { eq: is }) => is(m.id, ctx.memberId),
    columns: { displayName: true, specialty: true, parafa: true },
  });

  const address = [practice?.addressLine, practice?.city, practice?.county]
    .filter(Boolean)
    .join(", ");
  return {
    ok: true,
    status: r.status,
    documentId: r.document_id,
    patientId: r.patient_id,
    visitId: r.visit_id,
    data: {
      practiceName: practice?.name ?? "",
      practiceAddress: address || null,
      physicianName: physician?.displayName ?? "",
      physicianSpecialty: physician?.specialty ?? null,
      parafa: r.signer_parafa ?? physician?.parafa ?? null,
      patientName: r.full_name,
      recipient: r.recipient,
      body: r.body,
      confirmedAt: new Date(r.confirmed_at).toISOString(),
    },
  };
}
