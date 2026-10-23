import "server-only";

import { sql } from "drizzle-orm";

import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, type Tier2Tx } from "@/lib/db/session";

// The cumulative record behind the Fișa medicală tab (0060/0061): what the
// patient carries between visits, as opposed to what happened at one encounter
// (that is the confirmed-notes timeline in ClinicalPanels).
//
// CONFIRMED ROWS ONLY for history and medication — §4.5: they enter the record
// on confirmation. Unconfirmed declarations are already on the same tab, in the
// "De la pacient" review block; showing them here too would present a pending
// declaration as settled record.
//
// Allergies are NOT read here. They come from listAllergiesForPrescribing,
// which deliberately includes unconfirmed rows (safety signal, §7 rule 7) —
// one source, so the tab and the prescribing banner can never disagree.
//
// Supplements have no confirmation lifecycle (see portal/my-record.ts), so
// every active one is shown.
//
// Past rows come back too — stopped medication and supplements, resolved
// conditions, refuted allergies — each in its own list, so the UI can never
// mistake one for current. A refuted allergy in particular must stay out of
// the prescribing list (allergies.ts reads status = 'active' only) but is
// worth keeping on the chart: it is the answer to "why isn't this flagged?".

export type MedicalRecordIdentity = {
  sex: string | null;
  citizenship: string | null;
  idDocType: string | null;
  idDocNumber: string | null;
  address: string | null;
  familyDoctor: string | null;
  internalCode: string | null;
  firstSeenAt: string | null;
  lastSeenAt: string | null;
};

export type MedicalRecordInsurance = {
  insured: boolean;
  houseCode: string | null;
  category: string | null;
  exemptionBasis: string | null;
  validFrom: string | null;
  validTo: string | null;
  verifiedAt: string | null;
  verifiedSource: string | null;
};

export type MedicalRecordHistoryItem = {
  id: string;
  category: string;
  description: string;
  icd10Code: string | null;
  onsetDate: string | null;
  /** Set only on resolved items. */
  resolvedDate: string | null;
};

export type MedicalRecordMedication = {
  id: string;
  name: string;
  dci: string | null;
  dose: string | null;
  frequency: string | null;
  route: string | null;
  startedOn: string | null;
  /** Set only on stopped medication. */
  endedOn: string | null;
  prescribedExternally: boolean;
};

export type MedicalRecordSupplement = {
  id: string;
  name: string;
  dose: string | null;
  startedOn: string | null;
  endedOn: string | null;
  source: string;
};

export type MedicalRecordRefutedAllergy = {
  id: string;
  allergenText: string;
  reactionText: string | null;
  reason: string;
  deactivatedAt: string;
};

/** Datele de identitate and the insurance status: the record's non-clinical part. */
export type PatientIdentity = {
  identity: MedicalRecordIdentity;
  insurance: MedicalRecordInsurance | null;
};

export type MedicalRecord = {
  identity: MedicalRecordIdentity;
  insurance: MedicalRecordInsurance | null;
  history: MedicalRecordHistoryItem[];
  resolvedHistory: MedicalRecordHistoryItem[];
  medication: MedicalRecordMedication[];
  stoppedMedication: MedicalRecordMedication[];
  supplements: MedicalRecordSupplement[];
  stoppedSupplements: MedicalRecordSupplement[];
  refutedAllergies: MedicalRecordRefutedAllergy[];
};

const toHistory = (h: {
  id: string;
  category: string;
  description: string;
  icd10_code: string | null;
  onset_date: string | null;
  resolved_date: string | null;
}): MedicalRecordHistoryItem => ({
  id: h.id,
  category: h.category,
  description: h.description,
  icd10Code: h.icd10_code,
  onsetDate: h.onset_date,
  resolvedDate: h.resolved_date,
});

const toMedication = (m: {
  id: string;
  name: string;
  dci: string | null;
  dose: string | null;
  frequency: string | null;
  route: string | null;
  started_on: string | null;
  ended_on: string | null;
  prescribed_externally: boolean;
}): MedicalRecordMedication => ({
  id: m.id,
  name: m.name,
  dci: m.dci,
  dose: m.dose,
  frequency: m.frequency,
  route: m.route,
  startedOn: m.started_on,
  endedOn: m.ended_on,
  prescribedExternally: m.prescribed_externally,
});

const toSupplement = (s: {
  id: string;
  free_text: string;
  dose: string | null;
  started_on: string | null;
  ended_on: string | null;
  source: string;
}): MedicalRecordSupplement => ({
  id: s.id,
  name: s.free_text,
  dose: s.dose,
  startedOn: s.started_on,
  endedOn: s.ended_on,
  source: s.source,
});

const iso = (v: string | Date | null) => (v === null ? null : new Date(v).toISOString());

/**
 * Datele de identitate and the latest insurance status: the part of the
 * record reception may see (spec #1, D19). Shared with the clinical record so
 * both always read the same columns.
 */
async function readIdentityAndInsurance(
  tx: Tier2Tx,
  practiceId: string,
  patientId: string,
  opts: { withExemption: boolean },
): Promise<PatientIdentity> {
  const [identity] = (await tx.execute(sql`
    select p.sex, p.citizenship, p.id_doc_type, p.id_doc_number,
           p.address_line, p.address_city, p.address_county, p.address_postcode,
           pp.family_doctor, pp.internal_code, pp.first_seen_at, pp.last_seen_at
    from tier2.patients p
    left join tier2.practice_patient pp
      on pp.patient_id = p.id and pp.practice_id = ${practiceId}
    where p.id = ${patientId}
  `)) as unknown as {
    sex: string | null;
    citizenship: string | null;
    id_doc_type: string | null;
    id_doc_number: string | null;
    address_line: string | null;
    address_city: string | null;
    address_county: string | null;
    address_postcode: string | null;
    family_doctor: string | null;
    internal_code: string | null;
    first_seen_at: string | Date | null;
    last_seen_at: string | Date | null;
  }[];

  // Latest recorded status — insurance is a point-in-time fact, and the
  // newest verification is the one that applies to today's consultation.
  const [insurance] = (await tx.execute(sql`
    select insured, house_code, category,
           ${opts.withExemption ? sql`exemption_basis` : sql`null::text as exemption_basis`},
           valid_from::text as valid_from, valid_to::text as valid_to,
           verified_at, verified_source
    from tier2.patient_insurance
    where patient_id = ${patientId} and practice_id = ${practiceId}
    order by recorded_at desc
    limit 1
  `)) as unknown as {
    insured: boolean;
    house_code: string | null;
    category: string | null;
    exemption_basis: string | null;
    valid_from: string | null;
    valid_to: string | null;
    verified_at: string | Date | null;
    verified_source: string | null;
  }[];

  const address = identity
    ? [
        identity.address_line,
        identity.address_city,
        identity.address_county !== identity.address_city ? identity.address_county : null,
        identity.address_postcode,
      ]
        .filter(Boolean)
        .join(", ") || null
    : null;

  return {
    identity: {
      sex: identity?.sex ?? null,
      citizenship: identity?.citizenship ?? null,
      idDocType: identity?.id_doc_type ?? null,
      idDocNumber: identity?.id_doc_number ?? null,
      address,
      familyDoctor: identity?.family_doctor ?? null,
      internalCode: identity?.internal_code ?? null,
      firstSeenAt: iso(identity?.first_seen_at ?? null),
      lastSeenAt: iso(identity?.last_seen_at ?? null),
    },
    insurance: insurance
      ? {
          insured: insurance.insured,
          houseCode: insurance.house_code,
          category: insurance.category,
          exemptionBasis: insurance.exemption_basis,
          validFrom: insurance.valid_from,
          validTo: insurance.valid_to,
          verifiedAt: iso(insurance.verified_at),
          verifiedSource: insurance.verified_source,
        }
      : null,
  };
}

/**
 * Datele de identitate for any member (Recepția included): no anamnesis, no
 * medication, no allergies, and no exemption basis — the reason for a
 * health-insurance exemption can name a chronic illness.
 */
export async function getPatientIdentityForContext(
  ctx: PracticeContext,
  patientId: string,
): Promise<PatientIdentity> {
  return runWithAuditedPracticeContext(
    ctx,
    { action: "patient.read", resourceTable: "tier2.patients", patientId },
    (tx) => readIdentityAndInsurance(tx, ctx.practiceId, patientId, { withExemption: false }),
  );
}

export async function getMedicalRecordForContext(
  ctx: PracticeContext,
  patientId: string,
): Promise<MedicalRecord> {
  return runWithAuditedPracticeContext(
    ctx,
    {
      action: "patient.record.read",
      resourceTable: "tier2.patient_history_item",
      patientId,
    },
    async (tx) => {
      const { identity, insurance } = await readIdentityAndInsurance(tx, ctx.practiceId, patientId, {
        withExemption: true,
      });

      const history = (await tx.execute(sql`
        select id, category, description, icd10_code, status,
               onset_date::text as onset_date, resolved_date::text as resolved_date
        from tier2.patient_history_item
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
          and status in ('active', 'resolved') and confirmed_at is not null
        order by onset_date desc nulls last, recorded_at desc
      `)) as unknown as {
        id: string;
        category: string;
        description: string;
        icd10_code: string | null;
        status: string;
        onset_date: string | null;
        resolved_date: string | null;
      }[];

      const medication = (await tx.execute(sql`
        select id, coalesce(free_text, cim_code) as name, dci, dose, frequency, route,
               status, started_on::text as started_on, ended_on::text as ended_on,
               prescribed_externally
        from tier2.patient_medication
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
          and confirmed_at is not null
        order by ended_on desc nulls first, started_on desc nulls last, recorded_at desc
      `)) as unknown as {
        id: string;
        name: string;
        dci: string | null;
        dose: string | null;
        frequency: string | null;
        route: string | null;
        status: string;
        started_on: string | null;
        ended_on: string | null;
        prescribed_externally: boolean;
      }[];

      const supplements = (await tx.execute(sql`
        select id, free_text, dose, status, started_on::text as started_on,
               ended_on::text as ended_on, source
        from tier2.patient_supplement
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
        order by recorded_at desc
      `)) as unknown as {
        id: string;
        free_text: string;
        dose: string | null;
        status: string;
        started_on: string | null;
        ended_on: string | null;
        source: string;
      }[];

      const refuted = (await tx.execute(sql`
        select id, allergen_text, reaction_text, deactivation_reason, deactivated_at
        from tier2.patient_allergy
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
          and status in ('refuted', 'resolved')
        order by deactivated_at desc
      `)) as unknown as {
        id: string;
        allergen_text: string;
        reaction_text: string | null;
        deactivation_reason: string;
        deactivated_at: string | Date;
      }[];

      return {
        identity,
        insurance,
        history: history.filter((h) => h.status === "active").map(toHistory),
        resolvedHistory: history.filter((h) => h.status === "resolved").map(toHistory),
        medication: medication.filter((m) => m.status === "active").map(toMedication),
        stoppedMedication: medication.filter((m) => m.status === "stopped").map(toMedication),
        supplements: supplements.filter((s) => s.status === "active").map(toSupplement),
        stoppedSupplements: supplements.filter((s) => s.status === "stopped").map(toSupplement),
        refutedAllergies: refuted.map((a) => ({
          id: a.id,
          allergenText: a.allergen_text,
          reactionText: a.reaction_text,
          reason: a.deactivation_reason,
          deactivatedAt: new Date(a.deactivated_at).toISOString(),
        })),
      };
    },
  );
}
