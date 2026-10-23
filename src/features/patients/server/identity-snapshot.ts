import "server-only";

import { sql } from "drizzle-orm";

import type { IdentitySnapshot } from "@/features/patients/proposal-apply";
import type { Tier2Tx } from "@/lib/db/session";

/**
 * What the record holds now for every value a Propunere de modificare can
 * change: Datele de identitate, the cabinet's family doctor and the latest
 * insurance. The reviewer's old → new and the forms' "did anything change"
 * both read it, so they always compare against the same values.
 */
export async function readIdentitySnapshot(
  tx: Tier2Tx,
  practiceId: string,
  patientId: string,
): Promise<IdentitySnapshot | null> {
  const [p] = (await tx.execute(sql`
    select p.first_name, p.family_name, p.cnp, p.date_of_birth::text as date_of_birth,
           p.phone, p.email, p.sex, p.citizenship, p.id_doc_type, p.id_doc_number,
           p.address_line, p.address_city, p.address_county, pp.family_doctor
    from tier2.patients p
    left join tier2.practice_patient pp on pp.patient_id = p.id and pp.practice_id = ${practiceId}
    where p.id = ${patientId}
  `)) as unknown as Record<string, string | null>[];
  if (!p) return null;
  const [ins] = (await tx.execute(sql`
    select insured, house_code, category, exemption_basis,
           to_char(valid_from, 'YYYY-MM-DD') as valid_from, to_char(valid_to, 'YYYY-MM-DD') as valid_to
    from tier2.patient_insurance
    where patient_id = ${patientId} and practice_id = ${practiceId}
    order by recorded_at desc
    limit 1
  `)) as unknown as {
    insured: boolean | null;
    house_code: string | null;
    category: string | null;
    exemption_basis: string | null;
    valid_from: string | null;
    valid_to: string | null;
  }[];
  return {
    firstName: p.first_name,
    familyName: p.family_name,
    cnp: p.cnp,
    dateOfBirth: p.date_of_birth,
    phone: p.phone,
    email: p.email,
    sex: p.sex,
    citizenship: p.citizenship,
    idDocType: p.id_doc_type,
    idDocNumber: p.id_doc_number,
    addressLine: p.address_line,
    addressCity: p.address_city,
    addressCounty: p.address_county,
    familyDoctor: p.family_doctor,
    insurance: {
      insured: ins?.insured ?? null,
      houseCode: ins?.house_code ?? null,
      category: ins?.category ?? null,
      exemptionBasis: ins?.exemption_basis ?? null,
      validFrom: ins?.valid_from ?? null,
      validTo: ins?.valid_to ?? null,
    },
  };
}
