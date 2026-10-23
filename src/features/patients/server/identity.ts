import "server-only";

import { sql } from "drizzle-orm";

import { upsertUserAccountForPatient } from "@/features/accounts/server/user-accounts";
import { decideMatch, type MatchReason, type MatchRow } from "@/features/patients/match";
import type { PracticeContext } from "@/lib/auth/context";
import { isValidCnp } from "@/lib/cnp";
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
export type NewPerson = {
  /** The whole name as said or typed; split when the parts are not given. */
  name: string;
  firstName?: string | null;
  familyName?: string | null;
  phone: string;
  email?: string | null;
  cnp?: string | null;
  dateOfBirth?: string | null;
  guardian?: { name: string | null; relation: string; phone: string } | null;
};

export type RegisterResult =
  | { kind: "existing" | "created"; id: string }
  /** whenUnsure "ask": a person must choose among these, or confirm a new one. */
  | { kind: "ask"; reason: MatchReason; message: string; candidates: PatientCandidate[] }
  | { kind: "invalid"; message: string };

export const INVALID_PHONE =
  "Număr de telefon invalid. Un număr din străinătate se scrie cu prefixul țării (ex.: +49…).";

const SEARCH_LIMIT = 8;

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
    const words = q
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter(Boolean);
    if (words.length === 0) return [];
    // Every typed word appears in the name, or nearly does ("popesu").
    filter = sql.join(
      words.map(
        (w) => sql`(public.f_unaccent(lower(full_name)) like ${"%" + like(w) + "%"}
          or public.word_similarity(${w}, public.f_unaccent(lower(full_name))) >= 0.6)`,
      ),
      sql` and `,
    );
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
 * already said "Nu, pacient nou pe același număr".
 */
export async function registerPatient(
  ctx: PracticeContext,
  person: NewPerson,
  opts: { whenUnsure: "ask" | "create"; confirmedNew?: boolean },
): Promise<RegisterResult> {
  const name = person.name.trim();
  if (!name) return { kind: "invalid", message: "Numele pacientului este obligatoriu." };
  const phone = toE164(person.phone);
  if (!phone) return { kind: "invalid", message: INVALID_PHONE };
  const cnp = person.cnp?.trim() || null;
  if (cnp && !isValidCnp(cnp)) return { kind: "invalid", message: "CNP invalid." };
  const dateOfBirth = person.dateOfBirth || null;
  const variants = phoneVariants(phone);

  const id = crypto.randomUUID();
  const outcome = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.write", resourceTable: "tier2.patients", patientId: id },
    async (tx): Promise<RegisterResult> => {
      // Serialises concurrent registrations on one number: the second waits,
      // then sees the first one's record (READ COMMITTED, fresh snapshot).
      await tx.execute(
        sql`select pg_advisory_xact_lock(hashtext(${`${ctx.practiceId}:${phone}`}))`,
      );
      const rows = (await tx.execute(sql`
        select id, full_name, phone, cnp, date_of_birth::text as date_of_birth,
               phone in (${sql.join(variants.map((v) => sql`${v}`), sql`, `)}) as "onPhone"
        from tier2.patients
        where phone in (${sql.join(variants.map((v) => sql`${v}`), sql`, `)})
           ${cnp ? sql`or cnp = ${cnp}` : sql``}
        order by created_at
      `)) as unknown as (MatchRow & { phone: string | null; date_of_birth: string | null })[];

      const decision = decideMatch(rows, { fullName: name, cnp, dateOfBirth });
      if (decision.kind === "sure") {
        if (dateOfBirth) {
          await tx.execute(sql`
            update tier2.patients set date_of_birth = ${dateOfBirth}::date
            where id = ${decision.id} and date_of_birth is null
          `);
        }
        return { kind: "existing", id: decision.id };
      }
      if (decision.kind === "candidates" && !opts.confirmedNew && opts.whenUnsure === "ask") {
        const byId = new Map(rows.map((r) => [r.id, r]));
        return {
          kind: "ask",
          reason: decision.reason,
          message:
            decision.reason === "same-phone"
              ? "Pe acest număr există deja:"
              : "Mai mulți pacienți au acest nume pe acest număr:",
          candidates: decision.ids.map((i) => toCandidate(byId.get(i)!)),
        };
      }
      // A new patient. (#12 adds the Posibil duplicat flag when this follows
      // an unsure match.) App-generated id and no RETURNING: under FORCE RLS
      // the SELECT policy cannot see the row inside its own statement.
      const parts =
        person.firstName?.trim()
          ? { firstName: person.firstName.trim(), familyName: person.familyName?.trim() || null }
          : splitPatientName(name);
      const fullName = [parts.firstName, parts.familyName].filter(Boolean).join(" ");
      const guardian = person.guardian ?? null;
      // The CNP is stored but not marked valid (cnp_valid stays NULL): the
      // unique CNP index applies only to valid ones and is still global; it
      // becomes per cabinet in #8 (ADR 0001), which then marks it.
      await tx.execute(sql`
        insert into tier2.patients
          (id, first_name, family_name, full_name, phone, email, cnp,
           created_by_practice_id, date_of_birth, legal_guardian)
        values (${id}, ${parts.firstName}, ${parts.familyName}, ${fullName}, ${phone},
                ${person.email?.trim() || null}, ${cnp}, ${ctx.practiceId},
                ${dateOfBirth}::date, ${guardian ? JSON.stringify(guardian) : null}::jsonb)
      `);
      // The patient belongs to this cabinet (ADR 0001): the explicit link
      // carries what a cabinet keeps about its patient (family doctor, …).
      await tx.execute(sql`
        insert into tier2.practice_patient (practice_id, patient_id)
        values (${ctx.practiceId}, ${id})
        on conflict do nothing
      `);
      return { kind: "created", id };
    },
  );

  if (outcome.kind === "created") {
    // The person's platform-visible account (tier1, separate connection).
    // Best effort: it must never fail the registration.
    try {
      await upsertUserAccountForPatient({
        patientRef: outcome.id,
        fullName: name,
        phone,
        email: person.email?.trim() || null,
      });
    } catch (err) {
      console.error("user_accounts dual-write failed", err);
    }
  }
  return outcome;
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
