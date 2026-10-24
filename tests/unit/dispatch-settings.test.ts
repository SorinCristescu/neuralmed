import { describe, expect, it } from "vitest";

import {
  DEFAULT_DISPATCH,
  dispatchSettingsFrom,
} from "@/features/onboarding/dispatch-settings";

describe("dispatchSettingsFrom — reading what a practice stored", () => {
  it("falls back to the defaults for an empty or absent blob", () => {
    expect(dispatchSettingsFrom(null)).toEqual(DEFAULT_DISPATCH);
    expect(dispatchSettingsFrom({})).toEqual(DEFAULT_DISPATCH);
    expect(dispatchSettingsFrom({ formDispatch: "nonsense" })).toEqual(DEFAULT_DISPATCH);
  });

  it("keeps what a practice set and defaults only the rest", () => {
    const s = dispatchSettingsFrom({
      formDispatch: {
        kinds: { previsit_intake: { channels: ["email"], afterRegistrationHours: 6 } },
      },
    });
    expect(s.kinds.previsit_intake.channels).toEqual(["email"]);
    expect(s.kinds.previsit_intake.afterRegistrationHours).toBe(6);
    // Untouched fields keep the default rather than becoming undefined.
    expect(s.kinds.previsit_intake.beforeAppointmentHours).toBe(
      DEFAULT_DISPATCH.kinds.previsit_intake.beforeAppointmentHours,
    );
    expect(s.kinds.consent).toEqual(DEFAULT_DISPATCH.kinds.consent);
  });

  it("🔴 a consent can never be switched off, whatever is stored", () => {
    // Hand-edited, migrated, or written before this rule existed — a cabinet
    // that disabled GDPR consent would process patient data with no lawful
    // basis while the product quietly allowed it.
    const s = dispatchSettingsFrom({
      formDispatch: { kinds: { consent: { enabled: false } } },
    });
    expect(s.kinds.consent.enabled).toBe(true);
    // Non-consent kinds CAN be silenced.
    const off = dispatchSettingsFrom({
      formDispatch: { kinds: { previsit_intake: { enabled: false } } },
    });
    expect(off.kinds.previsit_intake.enabled).toBe(false);
  });

  it("refuses an empty channel list — that is a silent no-op, not a setting", () => {
    const s = dispatchSettingsFrom({
      formDispatch: { kinds: { consent: { channels: [] } } },
    });
    expect(s.kinds.consent.channels).toEqual(DEFAULT_DISPATCH.kinds.consent.channels);
    // Unknown channels are dropped, known ones kept.
    const mixed = dispatchSettingsFrom({
      formDispatch: { kinds: { consent: { channels: ["email", "carrier-pigeon"] } } },
    });
    expect(mixed.kinds.consent.channels).toEqual(["email"]);
  });

  it("sends by e-mail only: a stored WhatsApp channel is dropped (ADR-0002)", () => {
    for (const kind of ["consent", "previsit_intake", "admin_doc"] as const) {
      expect(DEFAULT_DISPATCH.kinds[kind].channels).toEqual(["email"]);
    }
    const s = dispatchSettingsFrom({
      formDispatch: {
        kinds: {
          consent: { channels: ["whatsapp", "email"] },
          previsit_intake: { channels: ["whatsapp"] },
        },
      },
    });
    expect(s.kinds.consent.channels).toEqual(["email"]);
    expect(s.kinds.previsit_intake.channels).toEqual(["email"]);
  });

  it("clamps hours and TTL instead of trusting them", () => {
    const s = dispatchSettingsFrom({
      formDispatch: {
        kinds: { consent: { afterRegistrationHours: -5, beforeAppointmentHours: 99999 } },
        invitationTtlDays: 0,
      },
    });
    expect(s.kinds.consent.afterRegistrationHours).toBe(0); // negative → default 0
    expect(s.kinds.consent.beforeAppointmentHours).toBe(720); // capped at 30 days
    expect(s.invitationTtlDays).toBe(1); // floor of 1 day
    expect(dispatchSettingsFrom({ formDispatch: { invitationTtlDays: 9999 } })
      .invitationTtlDays).toBe(90);
  });
});
