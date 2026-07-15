import "server-only";

import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";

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

export async function listUserAccounts(
  input: ListUserAccountsInput = {},
): Promise<UserAccountRow[]> {
  const filters = [];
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
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(
      input.sort === "name"
        ? asc(userAccounts.fullName)
        : desc(userAccounts.createdAt),
    )
    .limit(500);
}
