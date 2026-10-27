import "server-only";

import { sql } from "drizzle-orm";

import { proposalChanges, proposalDiff } from "@/features/patients/proposal-apply";
import { readIdentitySnapshot } from "@/features/patients/server/identity-snapshot";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext, runWithAuditedSystemContext, type Tier2Tx } from "@/lib/db/session";

// Creating a Propunere de modificare (spec #1, D11): what comes from outside
// the cabinet — here the new number a returning patient gave Recepția AI —
// never overwrites the Fișă. It waits for someone at the cabinet to accept it
// (declarations-review.ts), who sees old → new first. The profile of an
// account made on neuralmed.io arrives the same way when the account is
// linked (#85).

/** Where a proposal came from; the reviewer is told. */
export type ProposalSource = "reception_ai" | "portal_profile";

type Outcome = "proposed" | "unchanged" | "invalid";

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
): Promise<Outcome> {
  const changes = proposalChanges(values);
  if (changes.problems.length > 0) return "invalid";
  return runWithAuditedPracticeContext(ctx, writeAudit(patientId), (tx) => propose(tx, ctx.practiceId, patientId, changes, source));
}

/** The same, from outside any member's session (the portal profile, #85). */
export async function proposeIdentityChangeAsSystem(
  practiceId: string,
  patientId: string,
  values: Record<string, unknown>,
  source: ProposalSource,
): Promise<Outcome> {
  const changes = proposalChanges(values);
  if (changes.problems.length > 0) return "invalid";
  return runWithAuditedSystemContext(practiceId, writeAudit(patientId), (tx) => propose(tx, practiceId, patientId, changes, source));
}

const writeAudit = (patientId: string) => ({
  action: "patient_proposed_update.write" as const,
  resourceTable: "tier2.patient_proposed_update",
  patientId,
});

async function propose(
  tx: Tier2Tx,
  practiceId: string,
  patientId: string,
  changes: ReturnType<typeof proposalChanges>,
  source: ProposalSource,
): Promise<Outcome> {
  const record = await readIdentitySnapshot(tx, practiceId, patientId);
  if (!record || proposalDiff(record, changes).length === 0) return "unchanged";
  // The payload carries the normalised values, so the same number said
  // twice is recognised as one proposal.
  const payload = { source, ...changes.identity };
  const [waiting] = (await tx.execute(sql`
    select 1 from tier2.patient_proposed_update
    where patient_id = ${patientId} and practice_id = ${practiceId}
      and target = 'demographics' and status = 'pending'
      and payload = ${JSON.stringify(payload)}::jsonb
    limit 1
  `)) as unknown as unknown[];
  if (waiting) return "unchanged";
  await tx.execute(sql`
    insert into tier2.patient_proposed_update (patient_id, practice_id, target, payload, status)
    values (${patientId}, ${practiceId}, 'demographics', ${JSON.stringify(payload)}::jsonb, 'pending')
  `);
  return "proposed";
}
