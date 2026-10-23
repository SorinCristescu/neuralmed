import "server-only";

import { sql } from "drizzle-orm";

import { proposalChanges, proposalDiff } from "@/features/patients/proposal-apply";
import { readIdentitySnapshot } from "@/features/patients/server/identity-snapshot";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// Creating a Propunere de modificare (spec #1, D11): what comes from outside
// the cabinet — here the new number a returning patient gave Recepția AI —
// never overwrites the Fișă. It waits for someone at the cabinet to accept it
// (declarations-review.ts), who sees old → new first.

/** Where a proposal came from; the reviewer is told. */
export type ProposalSource = "reception_ai";

/**
 * Propose a change to Datele de identitate. "unchanged": the record already
 * holds these values, or the same change is already waiting; "invalid": a
 * value the record would refuse.
 */
export async function proposeIdentityChange(
  ctx: PracticeContext,
  patientId: string,
  values: Record<string, unknown>,
  source: ProposalSource,
): Promise<"proposed" | "unchanged" | "invalid"> {
  const changes = proposalChanges(values);
  if (changes.problems.length > 0) return "invalid";
  return runWithAuditedPracticeContext(
    ctx,
    { action: "patient_proposed_update.write", resourceTable: "tier2.patient_proposed_update", patientId },
    async (tx) => {
      const record = await readIdentitySnapshot(tx, ctx.practiceId, patientId);
      if (!record || proposalDiff(record, changes).length === 0) return "unchanged";
      // The payload carries the normalised values, so the same number said
      // twice is recognised as one proposal.
      const payload = { source, ...changes.identity };
      const [waiting] = (await tx.execute(sql`
        select 1 from tier2.patient_proposed_update
        where patient_id = ${patientId} and practice_id = ${ctx.practiceId}
          and target = 'demographics' and status = 'pending'
          and payload = ${JSON.stringify(payload)}::jsonb
        limit 1
      `)) as unknown as unknown[];
      if (waiting) return "unchanged";
      await tx.execute(sql`
        insert into tier2.patient_proposed_update (patient_id, practice_id, target, payload, status)
        values (${patientId}, ${ctx.practiceId}, 'demographics', ${JSON.stringify(payload)}::jsonb, 'pending')
      `);
      return "proposed";
    },
  );
}
