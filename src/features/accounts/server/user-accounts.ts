import "server-only";

import { and, asc, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";

import { realPracticeIdsSql } from "@/features/platform/realPractices";
import { db1 } from "@/lib/db/tier1/client";
import { userAccounts } from "@/lib/db/tier1/schema";

// The non-medical account directory (tier1). Holds ONLY name/email/phone —
// never CNP/DOB/clinical data (those stay in tier2 under FORCE RLS). This
// module is tier1-only and must never import db2.

// Mirror a tier2 patient's NON-MEDICAL fields into the tier1 account layer.
// Best-effort, idempotent on patient_ref: called from the patient-creation
// path so a new patient immediately has a platform-visible account. A failure
// here must never break the booking/patient flow — callers wrap in try/catch.
export async function upsertUserAccountForPatient(input: {
  patientRef: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
}): Promise<void> {
  await db1.execute(sql`
    insert into tier1.user_accounts (patient_ref, full_name, email, phone, status)
    values (${input.patientRef}, ${input.fullName}, ${input.email ?? null}, ${input.phone ?? null}, 'active')
    on conflict (patient_ref) where patient_ref is not null do nothing
  `);
}

// The same mirror after an accepted Propunere de modificare changed the
// name, phone or email (spec #1, D12): automations read the contact here.
export async function refreshUserAccountForPatient(input: {
  patientRef: string;
  fullName: string;
  phone: string | null;
  email: string | null;
}): Promise<void> {
  await db1.execute(sql`
    insert into tier1.user_accounts (patient_ref, full_name, email, phone, status)
    values (${input.patientRef}, ${input.fullName}, ${input.email}, ${input.phone}, 'active')
    on conflict (patient_ref) where patient_ref is not null
    do update set full_name = excluded.full_name, email = excluded.email, phone = excluded.phone
  `);
}

export type UserAccountRow = {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  status: string;
  contactConsent: boolean;
  createdAt: Date;
};

export type ListUserAccountsInput = {
  q?: string;
  status?: string;
  sort?: "name" | "recent";
};

// Platform → Pacienți lists the accounts of real cabinets' patients
// only. tier1 cannot see which cabinet created a patient (tier2), so an
// account belongs to a cabinet through what tier1 does hold: an appointment,
// an invoice or a portal link there. Test fixtures stay in the table.
// ${userAccounts} renders "tier1"."user_accounts", so the outer columns
// cannot be captured by the subqueries' own patient_ref / id.
const ofRealCabinet = sql`(
  exists (select 1 from tier1.appointments a
          where a.patient_ref = ${userAccounts}."patient_ref" and a.practice_id in ${realPracticeIdsSql})
  or exists (select 1 from tier1.invoices i
             where i.patient_ref = ${userAccounts}."patient_ref" and i.practice_id in ${realPracticeIdsSql})
  or exists (select 1 from tier1.user_account_links l
             where l.account_id = ${userAccounts}."id" and l.practice_id in ${realPracticeIdsSql})
)`;

export async function listUserAccounts(
  input: ListUserAccountsInput = {},
): Promise<UserAccountRow[]> {
  const filters: (SQL | undefined)[] = [ofRealCabinet];
  if (input.status) filters.push(eq(userAccounts.status, input.status));
  if (input.q) {
    const term = `%${input.q}%`;
    filters.push(
      or(
        ilike(userAccounts.fullName, term),
        ilike(userAccounts.email, term),
        ilike(userAccounts.phone, term),
      ),
    );
  }

  return db1
    .select({
      id: userAccounts.id,
      fullName: userAccounts.fullName,
      email: userAccounts.email,
      phone: userAccounts.phone,
      status: userAccounts.status,
      contactConsent: userAccounts.contactConsent,
      createdAt: userAccounts.createdAt,
    })
    .from(userAccounts)
    .where(and(...filters))
    .orderBy(
      input.sort === "name"
        ? asc(userAccounts.fullName)
        : desc(userAccounts.createdAt),
    )
    .limit(500);
}
