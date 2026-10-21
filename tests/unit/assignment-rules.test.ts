import { describe, expect, it } from "vitest";

import {
  computeAssignments,
  isSilenceCorrect,
  type EngineFacts,
} from "@/features/onboarding/rules";
import { foldConsents } from "@/features/onboarding/server/assign";

// W9 (spec §6.4). The assignment engine's eight rules, tested without a
// database — which is the point of keeping them pure: the consent rules are
// the easiest to get subtly wrong and the hardest to fixture.

const RETURNING: EngineFacts = {
  hasAccount: true,
  firstVisitAtPractice: false,
  consents: {
    gdpr_contact: { kind: "valid" },
    gdpr_health_data: { kind: "valid" },
    audio_recording: { kind: "valid" },
  },
  visitTypeIntakeKey: null,
  daysSinceCumulativeRefresh: 30,
  refreshIntervalDays: 365,
  isMinor: false,
};

const reasons = (f: EngineFacts) =>
  computeAssignments(f).assignments.map((a) => a.reason);

describe("§6.3 — silence is the correct behaviour", () => {
  it("a returning patient with everything current is asked for NOTHING", () => {
    const result = computeAssignments(RETURNING);
    expect(result.assignments).toEqual([]);
    expect(result.revokedFlags).toEqual([]);
    expect(isSilenceCorrect(result)).toBe(true);
  });
});

describe("§6.4 — the new-patient path", () => {
  it("a brand-new patient gets the full set", () => {
    const got = reasons({
      ...RETURNING,
      hasAccount: false,
      firstVisitAtPractice: true,
      consents: {},
    });
    expect(got).toContain("new_patient");
    expect(got).toContain("consent_missing");
  });

  it("does not ask the same questionnaire twice", () => {
    // Rule 1 (no account) and rule 4 (first visit) both point at the generic
    // intake. Asking twice would read to the patient as the system having lost
    // their answers.
    const assignments = computeAssignments({
      ...RETURNING,
      hasAccount: false,
      firstVisitAtPractice: true,
      consents: {},
    }).assignments;
    const keys = assignments.map((a) => a.templateKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("a first-timer is not ALSO asked to confirm data they never gave", () => {
    // Rule 6 (periodic refresh) is meaningless on a first visit — rule 4 is
    // already asking for everything.
    expect(
      reasons({
        ...RETURNING,
        firstVisitAtPractice: true,
        daysSinceCumulativeRefresh: null,
      }),
    ).not.toContain("periodic_update");
  });
});

describe("§6.4 — consent rules", () => {
  it("a missing consent is assigned", () => {
    expect(
      reasons({ ...RETURNING, consents: { gdpr_contact: { kind: "missing" } } }),
    ).toContain("consent_missing");
  });

  it("a superseded consent is assigned as EXPIRED, not missing", () => {
    // The distinction matters to the patient: "we updated the text, please
    // re-read it" is a different message from "you never agreed".
    const got = reasons({
      ...RETURNING,
      consents: {
        ...RETURNING.consents,
        gdpr_health_data: { kind: "superseded" },
      },
    });
    expect(got).toContain("consent_expired");
    expect(got).not.toContain("consent_missing");
  });

  it("🔴 a REVOKED consent assigns NOTHING and flags the practice", () => {
    // THE RULE MOST LIKELY TO BE BROKEN BY A WELL-MEANING EDIT. "The patient
    // has no valid consent, so send them the consent form" reads as obviously
    // correct and is wrong: a patient who revoked has ANSWERED, and re-asking
    // is pressure applied to a withdrawal that GDPR Art. 7(3) requires be as
    // easy to make as the original consent was to give.
    const result = computeAssignments({
      ...RETURNING,
      consents: {
        ...RETURNING.consents,
        gdpr_contact: { kind: "revoked", revokedAt: "2026-01-01T00:00:00.000Z" },
      },
    });
    expect(result.assignments).toEqual([]);
    expect(result.revokedFlags).toEqual([
      { consentKind: "gdpr_contact", revokedAt: "2026-01-01T00:00:00.000Z" },
    ]);
    // And it is NOT silence — the practice has something to look at.
    expect(isSilenceCorrect(result)).toBe(true);
    expect(result.revokedFlags.length).toBeGreaterThan(0);
  });

  it("🔴 revocation wins over every other reason to ask", () => {
    // Even a brand-new patient who revoked at another point in the flow is not
    // re-asked for that consent.
    const result = computeAssignments({
      ...RETURNING,
      hasAccount: false,
      firstVisitAtPractice: true,
      consents: {
        gdpr_contact: { kind: "revoked", revokedAt: "2026-01-01T00:00:00.000Z" },
      },
    });
    const keys = result.assignments.map((a) => a.templateKey);
    expect(keys).not.toContain("consent_gdpr_contact");
    // The others are still missing, so they are still asked.
    expect(keys).toContain("consent_gdpr_health_data");
  });

  it("🔴 recording consent is marked IN-OFFICE ONLY (Law 46/2003)", () => {
    // §6.4's last rule, and §11.1: "recording consent is collected in the
    // office, at the first visit, not at account creation."
    const assignments = computeAssignments({
      ...RETURNING,
      consents: { ...RETURNING.consents, audio_recording: { kind: "missing" } },
    }).assignments;
    const recording = assignments.find(
      (a) => a.templateKey === "consent_audio_recording",
    );
    expect(recording?.inOfficeOnly).toBe(true);
    // And the others are NOT — only the recording consent carries the rule.
    for (const a of assignments) {
      if (a.templateKey !== "consent_audio_recording") {
        expect(a.inOfficeOnly, a.templateKey).toBe(false);
      }
    }
  });
});

describe("§6.4 — the remaining rules", () => {
  it("a visit type's intake is assigned", () => {
    expect(
      reasons({ ...RETURNING, visitTypeIntakeKey: "cardiologie_clinical_note" }),
    ).toContain("visit_type");
  });

  it("stale cumulative data assigns an OPTIONAL refresh", () => {
    const assignments = computeAssignments({
      ...RETURNING,
      daysSinceCumulativeRefresh: 400,
    }).assignments;
    const refresh = assignments.find((a) => a.reason === "periodic_update");
    expect(refresh).toBeDefined();
    // "A short 'still accurate?' confirmation" — not a blocker.
    expect(refresh?.required).toBe(false);
  });

  it("fresh cumulative data assigns nothing", () => {
    expect(reasons({ ...RETURNING, daysSinceCumulativeRefresh: 10 })).not.toContain(
      "periodic_update",
    );
  });

  it("a RETURNING patient without a portal account is not handed the intake again", () => {
    // Almost nobody has a portal account, so «no account» alone sent the
    // questionnaire at every booking.
    expect(reasons({ ...RETURNING, hasAccount: false })).not.toContain("new_patient");
  });

  it("an unknown refresh date asks for nothing (it is never computed yet)", () => {
    expect(reasons({ ...RETURNING, daysSinceCumulativeRefresh: null })).not.toContain("periodic_update");
  });

  it("a minor missing the data consent is asked for it ONCE", () => {
    const assignments = computeAssignments({
      ...RETURNING,
      isMinor: true,
      consents: { ...RETURNING.consents, gdpr_health_data: { kind: "missing" } },
    }).assignments;
    expect(assignments.filter((a) => a.templateKey === "consent_gdpr_health_data")).toHaveLength(1);
  });

  it("a minor gets a guardian declaration", () => {
    expect(reasons({ ...RETURNING, isMinor: true })).toContain(
      "guardian_declaration",
    );
  });
});

describe("foldConsents — the newest row decides", () => {
  const row = (
    kind: string,
    granted: string,
    revoked: string | null,
    version: string | null = null,
  ) => ({
    kind,
    granted_at: granted,
    revoked_at: revoked,
    form_template_version_id: version,
  });

  it("grant → revoke reads as revoked", () => {
    // Rows arrive newest-first.
    expect(
      foldConsents([
        row("gdpr_contact", "2026-02-01", "2026-03-01"),
        row("gdpr_contact", "2026-01-01", null),
      ]).gdpr_contact,
    ).toEqual({ kind: "revoked", revokedAt: new Date("2026-03-01").toISOString() });
  });

  it("🔴 revoke → re-grant reads as VALID, not revoked", () => {
    // The mirror case, and the reason "any granted row exists" and "any
    // revoked row exists" are BOTH wrong readings. A patient who changed their
    // mind back must not be permanently locked out of a consent they re-gave.
    expect(
      foldConsents([
        row("gdpr_contact", "2026-04-01", null),
        row("gdpr_contact", "2026-01-01", "2026-03-01"),
      ]).gdpr_contact,
    ).toEqual({ kind: "valid" });
  });

  it("an older template version reads as superseded", () => {
    expect(
      foldConsents(
        [row("gdpr_health_data", "2026-01-01", null, "v1")],
        { gdpr_health_data: "v2" },
      ).gdpr_health_data,
    ).toEqual({ kind: "superseded" });
  });

  it("the current version reads as valid", () => {
    expect(
      foldConsents(
        [row("gdpr_health_data", "2026-01-01", null, "v2")],
        { gdpr_health_data: "v2" },
      ).gdpr_health_data,
    ).toEqual({ kind: "valid" });
  });

  it("no rows at all yields no state — the caller defaults to missing", () => {
    expect(foldConsents([])).toEqual({});
  });
});
