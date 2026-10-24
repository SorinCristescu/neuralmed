// @vitest-environment jsdom

import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/onboarding/server/patient-forms-actions", () => ({ resendFormsLink: vi.fn() }));
vi.mock("@/components/features/kiosk/HandOverButton", () => ({ HandOverButton: () => null }));

import { formStatus, invitationFailed, invitationLine } from "@/components/features/patients/PatientFormsCard";
import type { PatientFormItem, PatientFormsAppointment } from "@/features/onboarding/server/patient-forms";

// The profile's «Formulare»: each form says whether it is done and HOW.

const form = (over: Partial<PatientFormItem>): PatientFormItem => ({
  assignmentId: "a",
  title: "Consimțământ contact",
  isConsent: true,
  required: true,
  inOfficeOnly: false,
  status: "pending",
  completedAt: null,
  channel: null,
  ...over,
});

describe("formStatus", () => {
  it("says how a form was completed", () => {
    expect(formStatus(form({ status: "completed", channel: "link", completedAt: "2026-10-21T10:00:00Z" })).label).toBe(
      "Completat online · 21 oct.",
    );
    expect(formStatus(form({ status: "completed", channel: "paper" })).label).toBe("Semnat pe hârtie");
    expect(formStatus(form({ status: "completed", channel: "verbal" })).label).toBe("Acord verbal");
    expect(formStatus(form({ status: "completed", channel: "kiosk" })).label).toBe("Completat pe tabletă");
  });

  it("marks what is still owed, and what is signed only at the cabinet", () => {
    expect(formStatus(form({}))).toEqual({ label: "De completat", tone: "todo" });
    expect(formStatus(form({ inOfficeOnly: true })).label).toBe("Se semnează la cabinet");
  });
});

describe("invitationLine", () => {
  const base: PatientFormsAppointment = {
    appointmentId: "x",
    startsAt: "2026-10-23T11:00:00Z",
    visitTypeName: "Consult",
    appointmentStatus: "booked",
    forms: [],
    invitation: {
      id: "i",
      status: "opened",
      sentAt: "2026-10-21T10:00:00Z",
      openedAt: "2026-10-21T11:30:00Z",
      channels: ["email"],
      expiresAt: "2026-11-04T10:00:00Z",
      hasEmail: true,
      hasPhone: false,
      sendAttempts: 1,
      lastSendError: null,
      lastSendAttemptAt: "2026-10-21T10:00:00Z",
      sendFailedAt: null,
    },
  };

  it("says where the link went and whether it was opened", () => {
    expect(invitationLine(base)).toMatch(/^Link trimis pe email · .* · deschis /);
  });

  it("covers the cabinet choice, a not-yet-sent link and no link", () => {
    expect(invitationLine({ ...base, invitation: { ...base.invitation!, status: "revoked" } })).toBe(
      "Pacientul a ales să completeze la cabinet.",
    );
    expect(invitationLine({ ...base, invitation: { ...base.invitation!, sentAt: null } })).toMatch(/nu a fost trimis încă/);
    expect(invitationLine({ ...base, invitation: null })).toMatch(/Fără link/);
  });

  it("a failed attempt says why and that the job tries again", () => {
    const retrying = { ...base.invitation!, sentAt: null, sendAttempts: 1, lastSendError: "not_sent" as const };
    const line = invitationLine({ ...base, invitation: retrying });
    expect(line).toMatch(/^Linkul nu a plecat: emailul sau mesajul nu a fost livrat\./);
    expect(line).toMatch(/Încercarea 1 din 3; se reîncearcă automat\.$/);
  });

  it("🔴 a failed invitation (#74) says so, why, and that it is no longer retried", () => {
    const failed = {
      ...base.invitation!,
      sentAt: null,
      sendAttempts: 3,
      lastSendError: "no_channel" as const,
      lastSendAttemptAt: "2026-10-21T10:30:00Z",
      sendFailedAt: "2026-10-21T10:30:00Z",
    };
    const line = invitationLine({ ...base, invitation: failed });
    expect(line).toMatch(/^Linkul nu a putut fi trimis după 3 încercări/);
    expect(line).toMatch(/nu avem pe ce trimite/i);
    expect(line).toMatch(/Nu se mai reîncearcă automat: retrimiteți-l manual\.$/);
    expect(invitationFailed({ ...base, invitation: failed })).toBe(true);
    expect(invitationFailed(base)).toBe(false);
  });

  it("an invitation made only for the front desk's QR says where the forms are filled", () => {
    const qrOnly = { ...base.invitation!, sentAt: null, hasEmail: false, hasPhone: false, channels: [] };
    expect(invitationLine({ ...base, invitation: qrOnly })).toMatch(/se completează la cabinet, cu codul QR/);
    const pressedThrice = { ...qrOnly, sendAttempts: 3, lastSendError: "no_channel" as const, sendFailedAt: "2026-10-21T10:30:00Z" };
    expect(invitationFailed({ ...base, invitation: pressedThrice })).toBe(false);
  });
});
