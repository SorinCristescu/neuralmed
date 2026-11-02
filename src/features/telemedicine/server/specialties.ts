import "server-only";

import { asc, eq } from "drizzle-orm";

import type { TeleconsultRule } from "@/features/telemedicine/eligibility";
import { db1 } from "@/lib/db/tier1/client";
import { specialty, teleconsultSpecialties } from "@/lib/db/tier1/schema";

// The specialties of HG 1133/2022 (0143, #250) and the Platform's switches.

/** Every rule, for the eligibility checks. */
export async function loadTeleconsultRules(): Promise<TeleconsultRule[]> {
  return db1
    .select({
      specialtyCode: teleconsultSpecialties.specialtyCode,
      enabled: teleconsultSpecialties.enabled,
      inPersonFirst: teleconsultSpecialties.inPersonFirst,
    })
    .from(teleconsultSpecialties);
}

export type TeleconsultSpecialtyRow = TeleconsultRule & {
  name: string;
  hgName: string;
  hgLetter: string;
  updatedAt: string; // ISO
};

/** Platformă › Teleconsultații › Specialități, in the catalogue's alphabetical order. */
export async function listTeleconsultSpecialties(): Promise<TeleconsultSpecialtyRow[]> {
  const rows = await db1
    .select({
      specialtyCode: teleconsultSpecialties.specialtyCode,
      enabled: teleconsultSpecialties.enabled,
      inPersonFirst: teleconsultSpecialties.inPersonFirst,
      name: specialty.nameRo,
      hgName: teleconsultSpecialties.hgName,
      hgLetter: teleconsultSpecialties.hgLetter,
      updatedAt: teleconsultSpecialties.updatedAt,
    })
    .from(teleconsultSpecialties)
    .innerJoin(specialty, eq(specialty.code, teleconsultSpecialties.specialtyCode))
    .orderBy(asc(specialty.nameRo));
  return rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() }));
}

export type SpecialtySwitch = "enabled" | "inPersonFirst";

/** Flips one switch; false when the specialty is not in the list. */
export async function setTeleconsultSpecialtySwitch(
  code: string,
  which: SpecialtySwitch,
  value: boolean,
  by: string,
): Promise<boolean> {
  const updated = await db1
    .update(teleconsultSpecialties)
    .set({ [which]: value, updatedAt: new Date(), updatedBy: by })
    .where(eq(teleconsultSpecialties.specialtyCode, code))
    .returning({ code: teleconsultSpecialties.specialtyCode });
  return updated.length > 0;
}
