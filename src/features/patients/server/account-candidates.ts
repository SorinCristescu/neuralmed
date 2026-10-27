import "server-only";

import { sql } from "drizzle-orm";

import type { AccountCandidate } from "@/features/patients/match";
import type { Tier2Tx } from "@/lib/db/session";

/**
 * Inside a patient-portal transaction: whether the account already has a
 * record, and the unlinked records its verified phone or email reaches,
 * oldest first. RLS (0032) shows nothing else: the account's own rows and
 * the bind candidates.
 */
export async function readAccountCandidates(
  tx: Tier2Tx,
  clerkUserId: string,
): Promise<{ linked: boolean; candidates: AccountCandidate[] }> {
  const rows = (await tx.execute(sql`
    select id, full_name, date_of_birth::text as date_of_birth, created_by_practice_id,
           clerk_user_id is not null as linked
    from tier2.patients
    where clerk_user_id = ${clerkUserId}
       or (clerk_user_id is null
           -- A Persoană în grijă already linked to this account is never a
           -- candidate to become the holder's own record (0120).
           and id not in (select patient_id from tier2.patient_account_link
                          where clerk_user_id = ${clerkUserId}))
    order by created_at asc, id
  `)) as unknown as {
    id: string;
    full_name: string;
    date_of_birth: string | null;
    created_by_practice_id: string;
    linked: boolean;
  }[];
  return {
    linked: rows.some((r) => r.linked),
    candidates: rows
      .filter((r) => !r.linked)
      .map((r) => ({
        id: r.id,
        fullName: r.full_name,
        dateOfBirth: r.date_of_birth,
        practiceId: r.created_by_practice_id,
      })),
  };
}
