import "server-only";

import { eq, sql } from "drizzle-orm";

import { CONSENT_TEMPLATES } from "@/features/onboarding/rules";
import type { ConsentSigner } from "@/features/patients/consentSigner";
import type { Tier2Tx } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates } from "@/lib/db/tier1/schema";

// Turning an answered consent FORM into a consent RECORD.
//
// Shared by every surface that can collect one (the invitation link and the
// kiosk today, the portal later). An assignment marked "completed" with no row
// in tier2.consents looks done and means nothing: the capture gate, the
// compliance report and any audit read the consents table, not the assignment.
//
// ⚠️ THE KIND COMES FROM THE STARTER KEY, not from the form's fields. Field
// keys are practice-editable, so a cabinet renaming a field would silently stop
// producing consent records while every form still looked answered. The starter
// key is the same fact the assignment engine used when it decided the consent
// was owed (rules.ts CONSENT_TEMPLATES), so the write agrees with the decision
// by construction.

const KIND_BY_STARTER: Record<string, string> = Object.fromEntries(
  Object.entries(CONSENT_TEMPLATES).map(([kind, starter]) => [starter, kind]),
);

/** The consent kind a practice template stands for, or null if unclassifiable. */
export async function consentKindForTemplate(
  templateId: string,
): Promise<string | null> {
  const [tpl] = await db1
    .select({ starterKey: formTemplates.sourceStarterKey })
    .from(formTemplates)
    .where(eq(formTemplates.id, templateId))
    .limit(1);
  return tpl?.starterKey ? (KIND_BY_STARTER[tpl.starterKey] ?? null) : null;
}

function legalBasisFor(kind: string): string {
  // Art. 9(2)(a) for health data — the special-category basis the functional
  // spec calls out as distinct from the Art. 6(1)(a) contact consent.
  return kind === "gdpr_health_data" ? "art_9_2_a" : "art_6_1_a";
}

/**
 * Record a granted consent inside the caller's transaction.
 *
 * `collected_by` is deliberately left NULL. It is a MEMBER uuid — "which member
 * took this consent" — and on both surfaces nobody took it: the patient gave it
 * themselves, on their own phone or on a tablet handed to them. `method`
 * records how, and the kiosk session's `opened_by` already records which staff
 * member was accountable for the hand-over. Writing a staff id here would
 * attribute the patient's own act to an employee.
 *
 * ON CONFLICT DO NOTHING: 0011 keeps one ACTIVE consent per
 * (patient, practice, kind). Re-granting something already live is not an
 * error, it is a no-op.
 */
export async function recordConsent(
  tx: Tier2Tx,
  input: {
    patientId: string;
    practiceId: string;
    kind: string;
    formTemplateVersionId: string;
    documentVersion: string;
    method: "link" | "in_office" | "portal" | "whatsapp";
    /** Who signed (#46): the patient, or the Aparținător in their name. */
    signer: ConsentSigner;
  },
): Promise<void> {
  const guardian = input.signer.signedBy === "guardian" ? input.signer : null;
  await tx.execute(sql`
    insert into tier2.consents
      (patient_id, practice_id, kind, granted_at, method,
       form_template_version_id, legal_basis, document_version,
       signed_by, signer_name, signer_relation)
    values (${input.patientId}, ${input.practiceId}, ${input.kind}, now(),
            ${input.method}, ${input.formTemplateVersionId},
            ${legalBasisFor(input.kind)}, ${input.documentVersion},
            ${input.signer.signedBy}, ${guardian?.name ?? null}, ${guardian?.relation ?? null})
    on conflict do nothing
  `);
}
