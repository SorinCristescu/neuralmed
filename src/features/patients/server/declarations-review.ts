import "server-only";

import { sql } from "drizzle-orm";

import { refreshUserAccountForPatient } from "@/features/accounts/server/user-accounts";
import {
  proposalChanges,
  proposalDiff,
  recordProblems,
  type DiffRow,
  type ProposalChanges,
} from "@/features/patients/proposal-apply";
import { readIdentitySnapshot } from "@/features/patients/server/identity-snapshot";
import { canSchedule, isPhysician, NO_ROLE_YET } from "@/lib/auth/capabilities";
import type { PracticeContext } from "@/lib/auth/context";
import { uniqueViolation } from "@/lib/db/errors";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { splitPatientName } from "@/lib/patient-name";

// Staff review of what patients declared (W10 UI, plan phase C2).
//
// 🔴 THE MISSING HALF. features/portal/server/declarations.ts writes
// tier2.patient_proposed_update and marks cumulative rows
// `source='patient_declared'` with no confirming physician — and NOTHING in
// the application read either one. Shipping the patient side alone would mean
// patient claims accumulate unread for as long as it took to notice.
//
// Two distinct queues, because they are two distinct decisions:
//
//   pending PROPOSALS   — identity/demographics the patient asked to change.
//                         Accepting one rewrites the record, so it is an
//                         explicit act with a reason recorded on rejection.
//   UNCONFIRMED declarations — allergies, medication and history the patient
//                         stated. These are ALREADY in the record (an allergy
//                         already reaches prescribing, §10.3); confirming one
//                         promotes it from "the patient told us" to
//                         "the practice holds this".

export type PendingProposal = {
  id: string;
  patientId: string;
  target: string;
  payload: Record<string, unknown>;
  submittedAt: string;
  /** Datele de identitate: old → new, what accepting would change (D12). */
  diff: DiffRow[] | null;
  /** Values that would refuse the proposal if accepted now. */
  problems: string[];
};

/**
 * Who decides a proposal (spec #1, D12): Datele de identitate any working
 * member — Recepția, an admin without a role, the clinical roles; anything
 * clinical only the physician.
 */
function mayDecide(ctx: PracticeContext, target: string): boolean {
  return target === "demographics" ? canSchedule(ctx) : isPhysician(ctx);
}

export async function listPendingProposals(
  ctx: PracticeContext,
  patientId?: string,
): Promise<PendingProposal[]> {
  if (!canSchedule(ctx)) return [];
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "patient_proposed_update.read",
      resourceTable: "tier2.patient_proposed_update",
      ...(patientId ? { patientId } : {}),
    },
    async (tx) => {
      const rows = (await tx.execute(sql`
        select id, patient_id, target, payload, submitted_at
        from tier2.patient_proposed_update
        where practice_id = ${ctx.practiceId}
          and status = 'pending'
          ${patientId ? sql`and patient_id = ${patientId}` : sql``}
          ${isPhysician(ctx) ? sql`` : sql`and target = 'demographics'`}
        order by submitted_at
      `)) as unknown as {
        id: string;
        patient_id: string;
        target: string;
        payload: Record<string, unknown>;
        submitted_at: string | Date;
      }[];
      const proposals: PendingProposal[] = [];
      for (const r of rows) {
        let diff: DiffRow[] | null = null;
        let problems: string[] = [];
        if (r.target === "demographics") {
          const changes = proposalChanges(r.payload ?? {});
          const snapshot = await readIdentitySnapshot(tx, ctx.practiceId, r.patient_id);
          diff = snapshot ? proposalDiff(snapshot, changes) : [];
          problems = [...changes.problems, ...(snapshot ? recordProblems(snapshot, changes) : [])];
        }
        proposals.push({
          id: r.id,
          patientId: r.patient_id,
          target: r.target,
          payload: r.payload,
          submittedAt: new Date(r.submitted_at).toISOString(),
          diff,
          problems,
        });
      }
      return proposals;
    },
  );
  return rows ?? [];
}

export type ReviewErrorCode = "FORBIDDEN" | "VALIDATION" | "GONE" | "CONFLICT" | "ERROR";

export type ReviewOutcome = { ok: true; applied?: number } | { ok: false; code: ReviewErrorCode; error: string };

/**
 * Accept or reject a proposal.
 *
 * Accepting APPLIES it (Pas 4): before, it only recorded the decision and
 * someone retyped the values. The values pass the record's own rules first
 * (proposal-apply.ts); a value that fails refuses the whole proposal, so a
 * half-applied identity never exists. Identity goes to tier2.patients, the
 * family doctor to this practice's link, insurance as a NEW patient_insurance
 * row (the table is history: what we were told and when), completed with the
 * previous row's values the patient did not change.
 *
 * 🔴 A rejection MUST carry a reason (0070 CHECK). "Rejected" with no reason is
 * indistinguishable from "ignored" to the patient who asked.
 */
export async function reviewProposalForContext(
  ctx: PracticeContext,
  input: { proposalId: string; decision: "accepted" | "rejected"; note?: string },
): Promise<ReviewOutcome> {
  const note = input.note?.trim() ?? "";
  if (input.decision === "rejected" && note === "") {
    return { ok: false, code: "VALIDATION", error: "O respingere trebuie motivată." };
  }

  let proposedCnp: string | undefined;
  // Set inside the transaction when the name, phone or email changed.
  const accepted: { contact?: { patientId: string; fullName: string; phone: string | null; email: string | null } } = {};
  try {
    const outcome = await runWithAuditedPracticeContext(
      ctx,
      {
        action: "patient_proposed_update.write",
        resourceTable: "tier2.patient_proposed_update",
        resourceId: input.proposalId,
      },
      async (tx): Promise<ReviewOutcome> => {
        let applied = 0;
        const [proposal] = (await tx.execute(sql`
          select patient_id, target, payload from tier2.patient_proposed_update
          where id = ${input.proposalId} and practice_id = ${ctx.practiceId} and status = 'pending'
          for update
        `)) as unknown as { patient_id: string; target: string; payload: Record<string, unknown> }[];
        if (!proposal) return { ok: false, code: "GONE", error: "Propunerea nu mai este în așteptare." };
        if (!mayDecide(ctx, proposal.target)) {
          return {
            ok: false,
            code: "FORBIDDEN",
            error: proposal.target === "demographics" ? NO_ROLE_YET : "Doar medicul decide propunerile clinice.",
          };
        }

        // Only Datele de identitate are written into the record; a clinical
        // proposal is a decision the physician records.
        if (input.decision === "accepted" && proposal.target === "demographics") {
          const changes = proposalChanges(proposal.payload ?? {});
          const snapshot = await readIdentitySnapshot(tx, ctx.practiceId, proposal.patient_id);
          const problems = [...changes.problems, ...(snapshot ? recordProblems(snapshot, changes) : [])];
          if (problems.length > 0) {
            return { ok: false, code: "VALIDATION", error: `Nu se poate aplica: ${problems.join(" ")}` };
          }
          proposedCnp = changes.identity.cnp;
          applied = await applyChanges(tx, ctx, proposal.patient_id, changes);
          const id = changes.identity;
          if (id.firstName || id.familyName || id.phone || id.email) {
            const [now] = (await tx.execute(sql`
              select full_name, phone, email from tier2.patients where id = ${proposal.patient_id}
            `)) as unknown as { full_name: string; phone: string | null; email: string | null }[];
            if (now) {
              accepted.contact = { patientId: proposal.patient_id, fullName: now.full_name, phone: now.phone, email: now.email };
            }
          }
        }

        await tx.execute(sql`
          update tier2.patient_proposed_update
          set status = ${input.decision},
              reviewed_by = ${ctx.memberId},
              reviewed_at = now(),
              review_note = ${note || null}
          where id = ${input.proposalId}
        `);
        return { ok: true, applied };
      },
    );
    const contact = accepted.contact;
    if (outcome.ok && contact) {
      // The tier1 mirror the automations read follows (best effort).
      await refreshUserAccountForPatient({ patientRef: contact.patientId, ...contact }).catch((err: unknown) =>
        console.error("[declarations] user_accounts refresh failed:", err instanceof Error ? err.message : err),
      );
    }
    return outcome;
  } catch (err) {
    // The CNP is another patient's in this cabinet (0105): say whose.
    if (proposedCnp && uniqueViolation(err)?.constraint.includes("cnp")) {
      const holder = await cnpHolder(ctx, proposedCnp);
      return {
        ok: false,
        code: "CONFLICT",
        error: holder ? `Acest CNP este al pacientului ${holder}.` : "Acest CNP este al altui pacient al cabinetului.",
      };
    }
    console.error("[declarations] review failed:", err instanceof Error ? err.message : err);
    return { ok: false, code: "ERROR", error: "Propunerea nu a putut fi salvată. Încercați din nou." };
  }
}

async function cnpHolder(ctx: PracticeContext, cnp: string): Promise<string | null> {
  const [row] = await runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients" },
    async (tx) =>
      (await tx.execute(sql`
        select full_name from tier2.patients
        where cnp = ${cnp} and cnp_valid and created_by_practice_id = ${ctx.practiceId}
        limit 1
      `)) as unknown as { full_name: string }[],
  );
  return row?.full_name ?? null;
}

type Tx = Parameters<Parameters<typeof runWithAuditedPracticeContext>[2]>[0];

/** Writes the changes; returns how many values reached the record. */
async function applyChanges(tx: Tx, ctx: PracticeContext, patientId: string, changes: ProposalChanges): Promise<number> {
  const id = changes.identity;
  const columns: [string, string | boolean | undefined][] = [
    ["first_name", id.firstName],
    ["family_name", id.familyName],
    ["cnp", id.cnp],
    // A checked CNP is marked valid: the per-cabinet unique index (0105) applies to it.
    ["cnp_valid", id.cnp ? true : undefined],
    ["date_of_birth", id.dateOfBirth],
    ["phone", id.phone],
    ["email", id.email],
    ["sex", id.sex],
    ["citizenship", id.citizenship],
    ["id_doc_type", id.idDocType],
    ["id_doc_number", id.idDocNumber],
    ["address_line", id.addressLine],
    ["address_city", id.addressCity],
    ["address_county", id.addressCounty],
  ];
  const sets = columns
    .filter(([, v]) => v !== undefined)
    .map(([c, v]) => (c === "date_of_birth" ? sql`date_of_birth = ${v}::date` : sql`${sql.identifier(c)} = ${v}`));
  if (id.firstName || id.familyName) {
    // The trigger patients_sync_full_name (0053) rebuilds the whole name from
    // its parts. A record that only ever had a whole name is split first, so
    // a new family name keeps the first name.
    const [now] = (await tx.execute(sql`
      select first_name, family_name, full_name from tier2.patients where id = ${patientId}
    `)) as unknown as { first_name: string | null; family_name: string | null; full_name: string }[];
    const parts =
      now && (now.first_name || now.family_name)
        ? { firstName: now.first_name, familyName: now.family_name }
        : splitPatientName(now?.full_name ?? "");
    const firstName = id.firstName ?? parts.firstName;
    const familyName = id.familyName ?? parts.familyName;
    if (!id.firstName && firstName) sets.push(sql`first_name = ${firstName}`);
    if (!id.familyName && familyName) sets.push(sql`family_name = ${familyName}`);
  }
  if (sets.length > 0) {
    await tx.execute(sql`update tier2.patients set ${sql.join(sets, sql`, `)} where id = ${patientId}`);
  }
  if (changes.familyDoctor) {
    // An older patient may have no explicit link to the cabinet yet: the
    // family doctor creates it rather than vanishing (spec #1, case 10).
    await tx.execute(sql`
      insert into tier2.practice_patient (practice_id, patient_id, family_doctor)
      values (${ctx.practiceId}, ${patientId}, ${changes.familyDoctor})
      on conflict (practice_id, patient_id) do update set family_doctor = excluded.family_doctor
    `);
  }
  if (changes.insurance) {
    const [prev] = (await tx.execute(sql`
      select insured, house_code, category, exemption_basis,
             to_char(valid_from, 'YYYY-MM-DD') as valid_from, to_char(valid_to, 'YYYY-MM-DD') as valid_to
      from tier2.patient_insurance
      where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
      order by recorded_at desc limit 1
    `)) as unknown as {
      insured: boolean;
      house_code: string | null;
      category: string | null;
      exemption_basis: string | null;
      valid_from: string | null;
      valid_to: string | null;
    }[];
    const ins = changes.insurance;
    const insured = ins.insured ?? prev?.insured ?? true;
    // Not insured: the house, category and validity of a former insurance no longer describe the patient.
    const keep = <T,>(next: T | undefined, old: T | null | undefined) => (insured ? (next ?? old ?? null) : null);
    await tx.execute(sql`
      insert into tier2.patient_insurance
        (patient_id, practice_id, insured, house_code, category, exemption_basis,
         valid_from, valid_to, recorded_by)
      values (${patientId}, ${ctx.practiceId}, ${insured},
              ${keep(ins.houseCode, prev?.house_code)}, ${keep(ins.category, prev?.category)},
              ${keep(ins.exemptionBasis, prev?.exemption_basis)},
              ${keep(ins.validFrom, prev?.valid_from)}::date, ${keep(ins.validTo, prev?.valid_to)}::date,
              ${ctx.memberId || null})
    `);
  }
  const identityCount = Object.keys(id).length;
  return identityCount + (changes.familyDoctor ? 1 : 0) + (changes.insurance ? Object.keys(changes.insurance).length : 0);
}

export type UnconfirmedDeclaration = {
  id: string;
  kind: "allergy" | "medication" | "history";
  label: string;
  detail: string | null;
  recordedAt: string;
};

/**
 * What this patient declared that no physician has confirmed.
 *
 * ⚠️ Supplements are absent BY CONSTRUCTION, not by omission:
 * tier2.patient_supplement has no confirmation columns at all (W3), because a
 * supplement never becomes prescribable. There is nothing to confirm.
 */
export async function listUnconfirmedDeclarations(
  ctx: PracticeContext,
  patientId: string,
): Promise<UnconfirmedDeclaration[]> {
  const data = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "patient_allergy.read",
      resourceTable: "tier2.patient_allergy",
      patientId,
    },
    async (tx) => {
      const allergies = (await tx.execute(sql`
        select id, allergen_text, reaction_text, recorded_at
        from tier2.patient_allergy
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
          and status = 'active' and confirmed_at is null
          and source = 'patient_declared'
        order by recorded_at desc
      `)) as unknown as {
        id: string;
        allergen_text: string;
        reaction_text: string | null;
        recorded_at: string | Date;
      }[];

      const medication = (await tx.execute(sql`
        select id, coalesce(free_text, cim_code) as label, dose, recorded_at
        from tier2.patient_medication
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
          and status = 'active' and confirmed_at is null
          and source = 'patient_declared'
        order by recorded_at desc
      `)) as unknown as {
        id: string;
        label: string;
        dose: string | null;
        recorded_at: string | Date;
      }[];

      const history = (await tx.execute(sql`
        select id, description, category, recorded_at
        from tier2.patient_history_item
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
          and status = 'active' and confirmed_at is null
          and source = 'patient_declared'
        order by recorded_at desc
      `)) as unknown as {
        id: string;
        description: string;
        category: string;
        recorded_at: string | Date;
      }[];

      return { allergies, medication, history };
    },
  );
  if (!data) return [];

  const iso = (v: string | Date) => new Date(v).toISOString();
  return [
    ...data.allergies.map((r) => ({
      id: r.id,
      kind: "allergy" as const,
      label: r.allergen_text,
      detail: r.reaction_text,
      recordedAt: iso(r.recorded_at),
    })),
    ...data.medication.map((r) => ({
      id: r.id,
      kind: "medication" as const,
      label: r.label,
      detail: r.dose,
      recordedAt: iso(r.recorded_at),
    })),
    ...data.history.map((r) => ({
      id: r.id,
      kind: "history" as const,
      label: r.description,
      detail: r.category,
      recordedAt: iso(r.recorded_at),
    })),
  ];
}

/**
 * Confirm one declared item — promote it from "the patient told us" to
 * "the practice holds this".
 *
 * ⚠️ Allergies go through confirmAllergyForContext (W3), not through a generic
 * UPDATE here, because that function is the one place the allergy
 * confirmation rules live. The other two are plain confirmations.
 */
export async function confirmDeclarationForContext(
  ctx: PracticeContext,
  input: { id: string; kind: "medication" | "history" },
): Promise<ReviewOutcome> {
  const table =
    input.kind === "medication"
      ? sql`tier2.patient_medication`
      : sql`tier2.patient_history_item`;

  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action:
        input.kind === "medication"
          ? "patient_medication.write"
          : "patient_history.write",
      resourceTable:
        input.kind === "medication"
          ? "tier2.patient_medication"
          : "tier2.patient_history_item",
      resourceId: input.id,
    },
    async (tx) =>
      (await tx.execute(sql`
        update ${table}
        set confirmed_by = ${ctx.memberId}, confirmed_at = now()
        where id = ${input.id} and practice_id = ${ctx.practiceId}
          and confirmed_at is null
        returning id
      `)) as unknown as { id: string }[],
  ).catch(() => []);

  return (rows?.length ?? 0) > 0
    ? { ok: true }
    : { ok: false, code: "GONE", error: "Declarația nu mai poate fi confirmată." };
}
