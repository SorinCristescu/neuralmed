// The assignment engine's decision rules (W9, spec §6.4 :831-846).
//
// §6.4 is a table of eight rules that decide what a patient owes for an
// appointment. This module is that table and nothing else: it takes the FACTS
// about a patient and returns the decisions. It reads no database and writes
// none, so every rule — including the ones about consent state, which are the
// easiest to get subtly wrong — is testable without a fixture.
//
// ── THE RULE THAT IS NOT LIKE THE OTHERS ───────────────────────────────────
// 🔴 "Consent revoked → Nothing — record the state, flag to the practice."
//
// Seven rules add work. This one REMOVES it, and it is the one most likely to
// be broken by a well-meaning edit, because "the patient has no valid consent,
// so send them the consent form" reads as obviously correct. It is not: a
// patient who revoked has ANSWERED, and re-asking is both a dark pattern and,
// under GDPR Art. 7(3), pressure applied to a withdrawal that must be as easy
// to make as the original consent was to give. The practice is told; the
// patient is left alone.
//
// ── WHY "EXPIRED" AND "REVOKED" MUST NEVER BE COLLAPSED ────────────────────
// Both leave a patient without valid consent, and a single `hasConsent:
// boolean` would treat them identically — which is exactly the bug above.
// ConsentState below keeps them distinct at the type level, so the collapse
// cannot happen by accident in a caller.

/** What the practice knows about one consent kind for one patient. */
export type ConsentState =
  /** Never given. */
  | { kind: "missing" }
  /** Given against an older template version than the one now active. */
  | { kind: "superseded" }
  /** Given, current, valid. */
  | { kind: "valid" }
  /** 🔴 Withdrawn by the patient. Assigns NOTHING. */
  | { kind: "revoked"; revokedAt: string };

export type AssignmentReason =
  | "new_patient"
  | "consent_missing"
  | "consent_expired"
  | "first_visit"
  | "visit_type"
  | "specialty_intake"
  | "periodic_update"
  | "guardian_declaration";

export type AssignmentDecision = {
  reason: AssignmentReason;
  /** The template this decision points at — resolved by the caller. */
  templateKey: string;
  required: boolean;
  /**
   * 🔴 §6.4: recording consent is "assigned but marked in-office only
   * (Law 46/2003 — collected at the visit, not remotely)".
   */
  inOfficeOnly: boolean;
};

export type EngineFacts = {
  /** No portal account yet — §6.1's "new patient" branch. */
  hasAccount: boolean;
  /** Has this patient ever been seen at THIS practice? */
  firstVisitAtPractice: boolean;
  /** Consent state per kind, keyed by the tier2.consents `kind` values. */
  consents: Record<string, ConsentState>;
  /** The visit type's intake template key, if it has one. */
  visitTypeIntakeKey: string | null;
  /** Days since the cumulative record was last confirmed; null = never. */
  daysSinceCumulativeRefresh: number | null;
  /** The practice's refresh interval in days. */
  refreshIntervalDays: number;
  /** Under 18 — §6.4's guardian rule. */
  isMinor: boolean;
};

export type EngineResult = {
  assignments: AssignmentDecision[];
  /**
   * 🔴 Consent kinds the patient has REVOKED. Nothing is assigned for these;
   * the practice is flagged. Returned separately so a caller cannot mistake
   * them for "nothing to do".
   */
  revokedFlags: { consentKind: string; revokedAt: string }[];
};

/** The consent kinds tier2.consents recognises, and their starter keys. */
// Exported: the LINK surface has to write tier2.consents with the same kind the
// engine used to decide the assignment. Deriving it from the form's fields
// instead would break the moment a practice edits or renames one.
export const CONSENT_TEMPLATES: Record<string, string> = {
  gdpr_contact: "consent_gdpr_contact",
  gdpr_health_data: "consent_gdpr_health_data",
  audio_recording: "consent_audio_recording",
};

/**
 * 🔴 Law 46/2003. Recording consent is collected IN THE OFFICE, at the visit —
 * never remotely. §11.1 says the same: "recording consent is collected in the
 * office, at the first visit, not at account creation."
 */
const IN_OFFICE_ONLY_CONSENTS = new Set(["audio_recording"]);

/** The first-visit clinical set — §6.4's "First visit at this practice" row. */
const FIRST_VISIT_FORMS = [
  "intake_generic",
];

/**
 * Run §6.4's rule table.
 *
 * Deterministic and total: the same facts always produce the same decisions,
 * and every rule in the table has a branch here. A rule with no branch would
 * be a promise in the specification that nothing keeps — the defect class this
 * whole programme has been closing.
 */
export function computeAssignments(facts: EngineFacts): EngineResult {
  const assignments: AssignmentDecision[] = [];
  const revokedFlags: { consentKind: string; revokedAt: string }[] = [];
  const add = (
    reason: AssignmentReason,
    templateKey: string,
    opts?: { required?: boolean; inOfficeOnly?: boolean },
  ) => {
    assignments.push({
      reason,
      templateKey,
      required: opts?.required ?? true,
      inOfficeOnly: opts?.inOfficeOnly ?? false,
    });
  };

  // Rule 1 — "Patient has no account → account initialisation + identity/
  // contact + insurance."
  // Only for someone new to the practice: almost no patient has a portal
  // account, so «no account» alone re-sent the questionnaire at every booking.
  if (!facts.hasAccount && facts.firstVisitAtPractice) {
    add("new_patient", "intake_generic");
  }

  // Rules 2-3 — consent state. Ordered so `revoked` is handled FIRST: see the
  // header. A revoked consent assigns nothing, whatever else is true of it.
  for (const [consentKind, templateKey] of Object.entries(CONSENT_TEMPLATES)) {
    const state = facts.consents[consentKind] ?? { kind: "missing" as const };
    const inOfficeOnly = IN_OFFICE_ONLY_CONSENTS.has(consentKind);

    if (state.kind === "revoked") {
      revokedFlags.push({ consentKind, revokedAt: state.revokedAt });
      continue;
    }
    if (state.kind === "valid") continue;
    add(
      state.kind === "superseded" ? "consent_expired" : "consent_missing",
      templateKey,
      { inOfficeOnly },
    );
  }

  // Rule 4 — "First visit at this practice → allergies, medication, personal/
  // family history, procedures, risk factors."
  if (facts.firstVisitAtPractice) {
    for (const key of FIRST_VISIT_FORMS) {
      // Deduped against rule 1: a brand-new patient's first visit must not
      // produce the same questionnaire twice, which would read to them as the
      // system having lost their answers.
      if (assignments.some((a) => a.templateKey === key)) continue;
      add("first_visit", key);
    }
  }

  // Rule 5 — "Visit type / specialty has an intake template → that intake."
  if (facts.visitTypeIntakeKey) {
    if (!assignments.some((a) => a.templateKey === facts.visitTypeIntakeKey)) {
      add("visit_type", facts.visitTypeIntakeKey);
    }
  }

  // Rule 6 — "Cumulative data older than the practice's refresh interval → a
  // short 'still accurate?' confirmation form."
  //
  // `null` means never refreshed, which is only meaningful for a RETURNING
  // patient — a first-timer is already being asked everything by rule 4, and
  // asking them to confirm data they have not yet given would be nonsense.
  if (!facts.firstVisitAtPractice) {
    const days = facts.daysSinceCumulativeRefresh;
    // null = not known. The refresh date is not computed yet (assign.ts),
    // and treating «unknown» as «stale» asked every returning patient again.
    if (days !== null && days > facts.refreshIntervalDays) {
      add("periodic_update", "intake_generic", { required: false });
    }
  }

  // Rule 7 — "Minor patient → guardian declaration."
  // Once: when the data consent is already owed, the guardian signs that one.
  if (facts.isMinor && !assignments.some((a) => a.templateKey === "consent_gdpr_health_data")) {
    add("guardian_declaration", "consent_gdpr_health_data");
  }

  return { assignments, revokedFlags };
}

/**
 * §6.3: "If nothing is missing, no forms are sent — silence is the correct
 * behaviour."
 *
 * Named rather than left as `assignments.length === 0` at each call site,
 * because it is a RULE, not an incidental emptiness: a caller that treats an
 * empty result as an error and sends "something anyway" would be violating the
 * specification while looking defensive.
 */
export function isSilenceCorrect(result: EngineResult): boolean {
  return result.assignments.length === 0;
}
