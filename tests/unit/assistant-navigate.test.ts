import { beforeEach, describe, expect, it, vi } from "vitest";

import type { PracticeContext } from "@/lib/auth/context";

// Navigation tools (docs/plans/asistent-ghid-si-navigare.md, step 3): the
// href comes from the registry, and every record the link points at is
// re-checked against the doctor's own scope before anything opens. The real
// RLS / scope queries are covered by tests/isolation/assistant-navigate.test.ts.

const scope = vi.hoisted(() => ({ patientName: null as string | null, ownRows: [] as unknown[] }));

vi.mock("@/lib/db/session", () => ({
  runWithAuditedPracticeContext: vi.fn(async (_ctx, _audit, fn) =>
    fn({ execute: async () => (scope.patientName ? [{ full_name: scope.patientName, ok: 1 }] : []) }),
  ),
}));
vi.mock("@/lib/db/tier1/client", () => {
  const chain = { from: () => chain, where: () => chain, limit: async () => scope.ownRows };
  return { db1: { select: () => chain } };
});
vi.mock("@/lib/docs/source", () => ({
  source: {
    getPage: (slug: string[]) =>
      slug.join("/") === "programari/confirmare"
        ? { url: "/documentatie/programari/confirmare", data: { title: "Confirmarea unei programări" } }
        : slug.join("/") === "platforma/utilizatori"
          ? { url: "/documentatie/platforma/utilizatori", data: { title: "Utilizatori" } }
          : undefined,
  },
  pageAudience: (url: string) => (url.includes("platforma") ? ["platforma"] : ["all"]),
}));
const read = vi.hoisted(() => ({
  findOwnPatient: vi.fn(),
  getSchedule: vi.fn(),
  // The "my patient" rule itself (a consultation or a booking with me) is
  // live-DB tested: tests/isolation/assistant-booked-patient.test.ts.
  ownPatient: vi.fn(async () => (scope.patientName ? { fullName: scope.patientName } : null)),
}));
vi.mock("@/features/assistant/server/tools.read", () => read);

const { findAppointment, findPatientForNavigation, openScreen } = await import(
  "@/features/assistant/server/tools.navigate"
);

const ctx: PracticeContext = { practiceId: "p1", memberId: "m1", isAdmin: false, clinicalRole: "physician" };
const PATIENT = "6f1c2a9e-1d3b-4c55-8a77-0b2f4e6d8c11";
const APPT = "0a9b8c7d-6e5f-4a3b-9c2d-1e0f2a3b4c5d";

beforeEach(() => {
  scope.patientName = null;
  scope.ownRows = [];
});

describe("openScreen", () => {
  it("opens one of my patients, named on the label", async () => {
    scope.patientName = "Ion Popescu";
    expect(await openScreen(ctx, { screen: "patient", params: { patientId: PATIENT, tab: "analize" } })).toEqual({
      kind: "navigate",
      href: `/patients/${PATIENT}?tab=analize`,
      label: "Ion Popescu · Fișa pacientului › Analize",
    });
  });

  it("refuses a patient who is not mine", async () => {
    const r = await openScreen(ctx, { screen: "patient", params: { patientId: PATIENT } });
    expect(r.kind).toBe("refused");
  });

  it("refuses an appointment outside my calendar and opens one inside it", async () => {
    expect((await openScreen(ctx, { screen: "appointments", params: { appointmentId: APPT } })).kind).toBe("refused");
    scope.ownRows = [{ id: APPT }];
    expect(await openScreen(ctx, { screen: "appointments", params: { date: "2026-10-22", appointmentId: APPT } })).toMatchObject({
      kind: "navigate",
      href: `/appointments?view=day&date=2026-10-22&appointment=${APPT}`,
    });
  });

  it("opens a docs page the doctor may read, never one for another audience", async () => {
    expect(await openScreen(ctx, { screen: "documentatie", params: { slug: "programari/confirmare" } })).toEqual({
      kind: "navigate",
      href: "/documentatie/programari/confirmare",
      label: "Documentație › Confirmarea unei programări",
    });
    expect((await openScreen(ctx, { screen: "documentatie", params: { slug: "platforma/utilizatori" } })).kind).toBe("refused");
    expect((await openScreen(ctx, { screen: "documentatie", params: { slug: "nu/exista" } })).kind).toBe("refused");
  });

  it("refuses what the registry refuses, before any lookup", async () => {
    expect(await openScreen(ctx, { screen: "account", params: { tab: "membri" } })).toMatchObject({ kind: "refused" });
    expect(await openScreen(ctx, { screen: "javascript:alert(1)" })).toMatchObject({ kind: "refused" });
  });
});

describe("finders", () => {
  it("return ids and names only", async () => {
    read.findOwnPatient.mockResolvedValueOnce({
      candidates: [
        { id: PATIENT, fullName: "Ion Popescu", lastVisit: null, lastVisitLocal: null, nextAppointmentLocal: "joi, 22 octombrie, 12:00" },
      ],
    });
    expect(await findPatientForNavigation(ctx, { name: "popescu" })).toEqual({
      candidates: [{ patientId: PATIENT, fullName: "Ion Popescu", lastVisitLocal: null, nextAppointmentLocal: "joi, 22 octombrie, 12:00" }],
    });
  });

  it("find my appointments for a patient, ignoring diacritics, with the Bucharest day", async () => {
    read.getSchedule.mockResolvedValueOnce({
      items: [
        { appointmentId: APPT, startsAt: "2026-10-21T22:30:00.000Z", local: "joi, 22 octombrie, 01:30", endsAt: "", visitTypeName: "Consult", patientName: "Ștefan Ionescu", status: "booked" },
        { appointmentId: "x", startsAt: "2026-10-22T08:00:00.000Z", local: "", endsAt: "", visitTypeName: "Consult", patientName: "Ana Pop", status: "booked" },
      ],
    });
    const r = await findAppointment(ctx, { patientName: "stefan" });
    expect(read.getSchedule).toHaveBeenCalledWith(ctx, { fromIso: undefined, days: 14 });
    expect(r.candidates).toEqual([
      { appointmentId: APPT, date: "2026-10-22", local: "joi, 22 octombrie, 01:30", patientName: "Ștefan Ionescu", visitTypeName: "Consult" },
    ]);
  });
});
