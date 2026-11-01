import { describe, expect, it } from "vitest";

import { resolveScreen, SCREEN_IDS } from "@/features/assistant/navigation/screens";
import type { MemberCaps } from "@/lib/auth/capabilities";

// The screen registry (docs/plans/asistent-ghid-si-navigare.md, A): the only
// places the assistant may take the doctor. The href is always built here,
// never taken from the model; records it points at come back for the server
// to re-check.

const doctor: MemberCaps = { isAdmin: false, clinicalRole: "physician" };
const owner: MemberCaps = { isAdmin: true, clinicalRole: "physician" };
const reception: MemberCaps = { isAdmin: false, clinicalRole: "receptionist" };

const PATIENT = "6f1c2a9e-1d3b-4c55-8a77-0b2f4e6d8c11";
const APPT = "0a9b8c7d-6e5f-4a3b-9c2d-1e0f2a3b4c5d";

describe("resolveScreen", () => {
  it("builds the href for every screen with valid params", () => {
    const params: Record<string, unknown> = {
      patient: { patientId: PATIENT },
      visit: { visitId: APPT },
      form: { formId: APPT },
      account: { tab: "membri" },
      profile: { tab: "asistent" },
      documentatie: { slug: "programari/confirmare" },
    };
    for (const id of SCREEN_IDS) {
      const r = resolveScreen(owner, id, params[id] ?? {});
      expect(r.ok, id).toBe(true);
      if (r.ok) expect(r.target.href.startsWith("/"), id).toBe(true);
    }
  });

  it("takes tabs, days and records into the link", () => {
    expect(resolveScreen(doctor, "patient", { patientId: PATIENT, tab: "analize" })).toEqual({
      ok: true,
      target: { href: `/patients/${PATIENT}?tab=analize`, label: "Fișa pacientului › Analize", records: { patientId: PATIENT } },
    });
    const day = resolveScreen(doctor, "appointments", { date: "2026-10-22", appointmentId: APPT });
    expect(day.ok && day.target.href).toBe(`/appointments?view=day&date=2026-10-22&appointment=${APPT}`);
    expect(day.ok && day.target.records).toEqual({ appointmentId: APPT });
    expect(resolveScreen(owner, "account", { tab: "membri" })).toMatchObject({
      ok: true,
      target: { href: "/account?tab=membri", label: "Organizație › Membri" },
    });
    expect(resolveScreen(doctor, "patients", { q: "Popescu & Co" })).toMatchObject({
      ok: true,
      target: { href: "/patients?q=Popescu+%26+Co" },
    });
    expect(resolveScreen(doctor, "documentatie", { slug: "programari/confirmare" })).toMatchObject({
      ok: true,
      target: { href: "/documentatie/programari/confirmare", records: { docSlug: "programari/confirmare" } },
    });
  });

  it("opens a subtab of Organizație › Recepție (7.8)", () => {
    expect(resolveScreen(owner, "account", { tab: "receptie", sectiune: "voce" })).toMatchObject({
      ok: true,
      target: { href: "/account?tab=receptie&sectiune=voce", label: "Organizație › Recepție › Voce" },
    });
    expect(resolveScreen(owner, "account", { tab: "receptie", sectiune: "nu-exista" }).ok).toBe(false);
  });

  it("refuses unknown screens, bad params and pages the role does not open", () => {
    expect(resolveScreen(doctor, "https://evil.example", {}).ok).toBe(false);
    expect(resolveScreen(doctor, "patient", { patientId: "../../platform" }).ok).toBe(false);
    expect(resolveScreen(doctor, "patient", { patientId: PATIENT, tab: "parola" }).ok).toBe(false);
    expect(resolveScreen(doctor, "appointments", { date: "mâine" }).ok).toBe(false);
    expect(resolveScreen(doctor, "documentatie", { slug: "../../api/x" }).ok).toBe(false);
    expect(resolveScreen(doctor, "account", { tab: "membri" }).ok).toBe(false); // Organizație is the admin's
    expect(resolveScreen(reception, "reports", {}).ok).toBe(false);
  });

  it("opens a patient record for reception too (identity only; spec #1, D18)", () => {
    expect(resolveScreen(reception, "patient", { patientId: PATIENT }).ok).toBe(true);
    // A consultation is Date clinice: never for reception.
    expect(resolveScreen(reception, "visit", { visitId: PATIENT }).ok).toBe(false);
  });

  it("explains a refusal in Romanian for the model", () => {
    const r = resolveScreen(doctor, "account", { tab: "membri" });
    expect(!r.ok && r.error).toMatch(/nu are acces/);
  });
});
