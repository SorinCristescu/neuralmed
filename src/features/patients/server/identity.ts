import "server-only";

import { sql, type SQL } from "drizzle-orm";

import { refreshUserAccountForPatient, upsertUserAccountForPatient } from "@/features/accounts/server/user-accounts";
import { requestPatientAccount } from "@/features/portal/server/account-provision";
import { decideMatch, type MatchReason, type MatchRow } from "@/features/patients/match";
import { EMAIL_REQUIRED } from "@/features/patients/newPatientSchema";
import { flagDuplicates } from "@/features/patients/server/duplicates";
import type { PracticeContext } from "@/lib/auth/context";
import { cnpFacts, isValidCnp } from "@/lib/cnp";
import { uniqueViolation } from "@/lib/db/errors";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { splitPatientName } from "@/lib/patient-name";
import { phoneSearchPrefixes, phoneVariants, toE164 } from "@/lib/phone";

// The patients module (spec #1): search, Potrivirea pacientului and
// registration. Every entry point that looks for or creates a patient comes
// through here — the calendar, reception AI, the doctor's assistant — so the
// D2 rules (decideMatch) are applied the same way everywhere. A patient
// belongs to its cabinet (ADR 0001): RLS shows each cabinet only its own.

/** What a list of patients shows: enough for a person to tell them apart. */
export type PatientCandidate = {
  id: string;
  fullName: string;
  phone: string | null;
  dateOfBirth: string | null;
};

/** Someone entering the cabinet: Câmpurile minime plus what is known. */
/**
 * The Aparținător as the Fișă keeps it: the phone in the one format (D3),
 * the email lowercased, or absent (0121).
 */
export function guardianRecord(g: NonNullable<NewPerson["guardian"]>) {
  const email = g.email?.trim().toLowerCase() || null;
  return { name: g.name, relation: g.relation, phone: toE164(g.phone) ?? g.phone, ...(email ? { email } : {}) };
}

export type NewPerson = {
  /** The whole name as said or typed; split when the parts are not given. */
  name: string;
  firstName?: string | null;
  familyName?: string | null;
  /** Null only for «Fără telefon», which a person (never the AI) ticks. */
  phone: string | null;
  email?: string | null;
  /** «Fără email» (#75): why there is none. A person's call, like «Fără telefon». */
  noEmailReason?: string | null;
  cnp?: string | null;
  dateOfBirth?: string | null;
  /** The Aparținător; their own email (0121) is where emails about the child go. */
  guardian?: { name: string | null; relation: string; phone: string; email?: string | null } | null;
};

/** How an existing patient was recognised. */
export type MatchedBy = "cnp" | "phone-and-name";

export type RegisterResult =
  | { kind: "created"; id: string }
  /** Already a patient of the cabinet: found by the CNP, or by phone and name. */
  | { kind: "existing"; id: string; matchedBy: MatchedBy; patient: PatientCandidate }
  /** whenUnsure "ask": a person must choose among these, or confirm a new one. */
  | { kind: "ask"; reason: MatchReason; message: string; candidates: PatientCandidate[] }
  | { kind: "invalid"; message: string };

const ASK_MESSAGE: Record<MatchReason, string> = {
  "same-phone": "Pe acest număr există deja:",
  ambiguous: "Mai mulți pacienți au acest nume pe acest număr:",
  "same-name": "Există deja un pacient fără telefon cu acest nume:",
};

export const INVALID_PHONE =
  "Număr de telefon invalid. Un număr din străinătate se scrie cu prefixul țării (ex.: +49…).";

const SEARCH_LIMIT = 8;

/**
 * A name as typed or said, as a filter on `full_name`: every word appears in
 * the name, in any order, without diacritics, or nearly does ("popesu").
 * Null when there is no word to look for. Shared by the patient search below
 * and the doctor's assistant (tools.read.ts).
 */
export function patientNameFilter(query: string, column: SQL = sql`full_name`): SQL | null {
  const like = (v: string) => v.replace(/[\\%_]/g, (m) => "\\" + m);
  const words = query
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
  if (words.length === 0) return null;
  return sql.join(
    words.map(
      (w) => sql`(public.f_unaccent(lower(${column})) like ${"%" + like(w) + "%"}
        or public.word_similarity(${w}, public.f_unaccent(lower(${column}))) >= 0.6)`,
    ),
    sql` and `,
  );
}

/**
 * The cabinet's patients for what was typed: a name (any order, without
 * diacritics, a small slip tolerated), a phone in any spelling, or the
 * start of a CNP.
 */
export async function searchPatients(
  ctx: PracticeContext,
  query: string,
): Promise<PatientCandidate[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const prefixes = phoneSearchPrefixes(q);
  const like = (v: string) => v.replace(/[\\%_]/g, (m) => "\\" + m);

  let filter;
  if (prefixes) {
    const digits = q.replace(/\D/g, "");
    filter = sql`(${sql.join(
      prefixes.map((p) => sql`phone like ${like(p) + "%"}`),
      sql` or `,
    )} or cnp like ${like(digits) + "%"})`;
  } else {
    const byName = patientNameFilter(q);
    if (!byName) return [];
    filter = byName;
  }

  const rows = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select id, full_name, phone, date_of_birth::text as date_of_birth
        from tier2.patients
        where ${filter}
        order by full_name
        limit ${SEARCH_LIMIT}
      `)) as unknown as { id: string; full_name: string; phone: string | null; date_of_birth: string | null }[],
  );
  return rows.map(toCandidate);
}

/**
 * Find or create the patient for a person entering now, by Potrivirea
 * pacientului. whenUnsure: "ask" (a person is there to choose) returns the
 * candidates; "create" (the AI) makes a new record. confirmedNew: the person
 * already said «Nu, pacient nou».
 */
export async function registerPatient(
  ctx: PracticeContext,
  person: NewPerson,
  opts: {
    whenUnsure: "ask" | "create";
    confirmedNew?: boolean;
    /** Records this person may be, known before matching (an unverified claim). */
    possibleDuplicateOf?: string[];
  },
): Promise<RegisterResult> {
  const name = person.name.trim();
  if (!name) return { kind: "invalid", message: "Numele pacientului este obligatoriu." };
  // «Fără telefon» is a person's call (D9): the AI always has the caller's number.
  if (person.phone === null && opts.whenUnsure === "create") {
    return { kind: "invalid", message: "Telefonul pacientului lipsește." };
  }
  const phone = person.phone === null ? null : toE164(person.phone);
  const email = person.email?.trim() || null;
  // «Fără email» is a person's call too: the AI never ticks it.
  const noEmailReason = email || opts.whenUnsure !== "ask" ? null : person.noEmailReason?.trim() || null;
  if (person.phone !== null && !phone) return { kind: "invalid", message: INVALID_PHONE };
  const cnp = person.cnp?.trim() || null;
  if (cnp && !isValidCnp(cnp)) return { kind: "invalid", message: "CNP invalid." };
  // The CNP says the birth date and the sex (D5); a typed date wins.
  const fromCnp = cnp ? cnpFacts(cnp) : null;
  const dateOfBirth = person.dateOfBirth || fromCnp?.dateOfBirth || null;
  const variants = phone ? phoneVariants(phone) : [];
  // Without a phone, the "same contact" is another phone-less record with
  // the very same name: never a sure match (a name alone never decides),
  // always a question.
  const onPhone = variants.length
    ? sql`phone in (${sql.join(variants.map((v) => sql`${v}`), sql`, `)})`
    : sql`(phone is null and lower(full_name) = lower(${name}))`;

  const id = crypto.randomUUID();
  let outcome: RegisterResult;
  try {
    outcome = await runWithAuditedPracticeContext(
      ctx,
      { action: "patient.write", resourceTable: "tier2.patients", patientId: id },
      async (tx): Promise<RegisterResult> => {
        // Serialises concurrent registrations of one number and of one CNP:
        // the second waits, then sees the first one's record (READ COMMITTED,
        // fresh snapshot). Keys in a fixed order, so two writers never deadlock.
        const keys = [phone ?? `name:${name.toLowerCase()}`, cnp ? `cnp:${cnp}` : null]
          .filter((k): k is string => k !== null)
          .sort();
        for (const key of keys) {
          await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`${ctx.practiceId}:${key}`}))`);
        }
        const rows = (await tx.execute(sql`
          select id, full_name, phone, cnp, date_of_birth::text as date_of_birth,
                 ${onPhone} as "onPhone"
          from tier2.patients
          where ${onPhone}
             ${cnp ? sql`or cnp = ${cnp}` : sql``}
          order by created_at
        `)) as unknown as (MatchRow & { phone: string | null; date_of_birth: string | null })[];

        let decision = decideMatch(rows, { fullName: name, cnp, dateOfBirth });
        // No phone: a same-named phone-less record is only a candidate.
        if (!phone && decision.kind === "sure") {
          const sureId = decision.id;
          if (!(cnp && rows.find((r) => r.id === sureId)?.cnp === cnp)) {
            decision = { kind: "candidates", reason: "same-name", ids: [sureId] };
          }
        }
        if (decision.kind === "sure") {
          if (dateOfBirth) {
            await tx.execute(sql`
              update tier2.patients set date_of_birth = ${dateOfBirth}::date
              where id = ${decision.id} and date_of_birth is null
            `);
          }
          const found = rows.find((r) => r.id === decision.id)!;
          return {
            kind: "existing",
            id: decision.id,
            matchedBy: cnp && found.cnp === cnp ? "cnp" : "phone-and-name",
            patient: toCandidate(found),
          };
        }
        if (decision.kind === "candidates" && !opts.confirmedNew && opts.whenUnsure === "ask") {
          const byId = new Map(rows.map((r) => [r.id, r]));
          return {
            kind: "ask",
            reason: decision.reason,
            message: ASK_MESSAGE[decision.reason],
            candidates: decision.ids.map((i) => toCandidate(byId.get(i)!)),
          };
        }
        // The email is one of the Câmpuri minime (#75): a person at the desk
        // records it or ticks «Fără email» with a reason. The AI books anyway
        // and Recepția is asked to get it (1.9). Checked here, on creation
        // only: a patient the cabinet already has is found without it.
        if (opts.whenUnsure === "ask" && !email && !noEmailReason && !person.guardian?.email?.trim()) {
          return { kind: "invalid", message: EMAIL_REQUIRED };
        }
        // A new patient. App-generated id and no RETURNING: under FORCE RLS
        // the SELECT policy cannot see the row inside its own statement.
        const parts =
          person.firstName?.trim()
            ? { firstName: person.firstName.trim(), familyName: person.familyName?.trim() || null }
            : splitPatientName(name);
        const fullName = [parts.firstName, parts.familyName].filter(Boolean).join(" ");
        // The Aparținător's phone in the one format (D3): messages go there.
        const guardian = person.guardian ? guardianRecord(person.guardian) : null;
        // A checked CNP is marked valid: the unique index (0105) applies to
        // valid CNPs, per cabinet (ADR 0001).
        await tx.execute(sql`
          insert into tier2.patients
            (id, first_name, family_name, full_name, phone, email, no_email_reason, cnp, cnp_valid, sex,
             created_by_practice_id, date_of_birth, legal_guardian)
          values (${id}, ${parts.firstName}, ${parts.familyName}, ${fullName}, ${phone},
                  ${email}, ${noEmailReason}, ${cnp}, ${cnp ? true : null},
                  ${fromCnp?.sex ?? null}, ${ctx.practiceId},
                  ${dateOfBirth}::date, ${guardian ? JSON.stringify(guardian) : null}::jsonb)
        `);
        // The patient belongs to this cabinet (ADR 0001): the explicit link
        // carries what a cabinet keeps about its patient (family doctor, …).
        await tx.execute(sql`
          insert into tier2.practice_patient (practice_id, patient_id)
          values (${ctx.practiceId}, ${id})
          on conflict do nothing
        `);
        // Posibil duplicat (D14): the candidates the AI could not choose
        // among («creează și semnalează»), and anyone who looks like them.
        await flagDuplicates(
          tx,
          ctx.practiceId,
          { id, fullName, phone, dateOfBirth },
          [
            ...(decision.kind === "candidates" && opts.whenUnsure === "create" ? decision.ids : []),
            ...(opts.possibleDuplicateOf ?? []),
          ],
        );
        return { kind: "created", id };
      },
    );
  } catch (err) {
    // Two people registering one CNP at the same moment from different
    // phones: the per-cabinet index (0105) stops the second, who is told
    // whose CNP it is — not a server error.
    if (!cnp || !uniqueViolation(err)?.constraint.includes("cnp")) throw err;
    const holder = await findByCnp(ctx, cnp);
    if (!holder) throw err;
    outcome = { kind: "existing", id: holder.id, matchedBy: "cnp", patient: holder };
  }

  if (outcome.kind === "created") {
    // The person's platform-visible account (tier1, separate connection).
    // Best effort: it must never fail the registration.
    try {
      await upsertUserAccountForPatient({
        patientRef: outcome.id,
        fullName: name,
        phone,
        email,
      });
    } catch (err) {
      console.error("user_accounts dual-write failed", err);
    }
  }
  // A new Pacient with an email gets a Cont de pacient (#83), in the background.
  if (outcome.kind === "created" && (email || person.guardian?.email?.trim())) {
    await requestPatientAccount(ctx.practiceId, outcome.id);
  }
  return outcome;
}

/**
 * What a person at the desk typed for a patient the cabinet already has
 * (#75): an email fills only a record without one, «Fără email» only a
 * record with neither an email nor the mark. Nothing on record is overwritten.
 */
export async function fillMissingEmail(
  ctx: PracticeContext,
  patientId: string,
  contact: { email?: string | null; noEmailReason?: string | null },
): Promise<void> {
  const email = contact.email?.trim() || null;
  const noEmailReason = email ? null : contact.noEmailReason?.trim() || null;
  if (!email && !noEmailReason) return;
  const [filled] = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patients", patientId },
    async (tx) =>
      (await tx.execute(
        email
          ? sql`
              update tier2.patients set email = ${email}
              where id = ${patientId} and nullif(btrim(email), '') is null
              returning id, full_name, phone
            `
          : sql`
              update tier2.patients set no_email_reason = ${noEmailReason}
              where id = ${patientId} and nullif(btrim(email), '') is null and no_email_reason is null
              returning id, full_name, phone
            `,
      )) as unknown as { id: string; full_name: string; phone: string | null }[],
  );
  if (!email || !filled) return;
  // The completed email gets its Cont de pacient (#83), in the background.
  await requestPatientAccount(ctx.practiceId, filled.id);
  // The tier1 mirror the automations read follows (best effort).
  await refreshUserAccountForPatient({ patientRef: filled.id, fullName: filled.full_name, phone: filled.phone, email }).catch(
    (err: unknown) => console.error("[patient email] user_accounts refresh failed:", err instanceof Error ? err.message : err),
  );
}

async function findByCnp(ctx: PracticeContext, cnp: string): Promise<PatientCandidate | null> {
  const [row] = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select id, full_name, phone, date_of_birth::text as date_of_birth
        from tier2.patients where cnp = ${cnp}
        limit 1
      `)) as unknown as { id: string; full_name: string; phone: string | null; date_of_birth: string | null }[],
  );
  return row ? toCandidate(row) : null;
}

function toCandidate(r: {
  id: string;
  full_name: string;
  phone: string | null;
  date_of_birth: string | Date | null;
}): PatientCandidate {
  return {
    id: r.id,
    fullName: r.full_name,
    phone: r.phone,
    dateOfBirth: r.date_of_birth ? String(r.date_of_birth).slice(0, 10) : null,
  };
}
