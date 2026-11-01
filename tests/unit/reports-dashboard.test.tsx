// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Rapoarte (7.11): no Financiar tab; the doctor's assistant counted apart
// from the Recepția AI; a physician sees their own activity only — no
// cabinet-wide AI usage, no per-physician breakdown.

vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock("@/features/reports/server/actions", () => ({ getReportsSeries: vi.fn() }));
// The charts load lazily (recharts); here a stub names the chart and its series.
vi.mock("next/dynamic", () => ({
  default: () =>
    function Chart(props: { title?: string; series?: { label: string }[]; items?: unknown[] }) {
      return (
        <figure aria-label={props.title ?? "grafic"}>
          {props.series?.map((s) => <span key={s.label}>{s.label}</span>)}
        </figure>
      );
    },
}));

import { ReportsDashboard } from "@/components/features/reports/ReportsDashboard";
import type { ReportsSeries } from "@/features/reports/server/actions";

const day = "2026-10-15";
const series = (over: Partial<ReportsSeries>): ReportsSeries => ({
  bucket: "day",
  physicians: [{ id: "p1", name: "Dr. A", specialty: "cardiologie" }],
  scheduling: [{ date: day, booked: 2, completed: 3, cancelled: 1, noShow: 0, phone: 1, portal: 1, direct: 0, manual: 3 }],
  byPhysician: [{ key: "p1", label: "Dr. A", value: 5, secondary: 1 }],
  bySpecialty: [{ key: "cardiologie", label: "cardiologie", value: 5, secondary: 1 }],
  reception: [{ date: day, sessions: 4, booked: 1, rescheduled: 0, cancelled: 0, escalated: 1, abandoned: 0 }],
  ai: [{ date: day, assistant: 7, reception: 12, extract: 2, formDraft: 0, classify: 3, scribeDrafts: 2, sttMinutes: 5, ttsChars: 100, tokens: 5000 }],
  aiUsage: "cabinet",
  canExportTeamActivity: true,
  canExportAccessLog: true,
  canExportConsents: true,
  ...over,
});
const filters = { preset: "1m" as const, fromIso: "2026-10-01T00:00:00.000Z", toIso: "2026-10-31T00:00:00.000Z", physicianId: null, specialty: null };

function renderAt(tab: string, data: ReportsSeries) {
  window.history.replaceState(null, "", `/reports?tab=${tab}`);
  return render(<ReportsDashboard initial={data} initialFilters={filters} />);
}

afterEach(() => cleanup());

describe("ReportsDashboard", () => {
  it("has Operațional, Clinic and Export — no Financiar", () => {
    renderAt("operational", series({}));
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Operațional", "Clinic", "Export"]);
  });

  it("counts the assistant's questions apart from the Recepția AI", () => {
    renderAt("clinic", series({}));
    const kpi = screen.getByText("Întrebări asistent").parentElement!;
    expect(within(kpi).getByText("7")).toBeTruthy();
    const usage = screen.getByRole("figure", { name: "Utilizare AI pe activități" });
    expect(within(usage).getByText("Asistent")).toBeTruthy();
    expect(within(usage).getByText("Recepția AI")).toBeTruthy();
  });

  it("an administrator sees the Recepția AI calls and the per-physician breakdown", () => {
    renderAt("operational", series({}));
    expect(screen.getByRole("figure", { name: "Recepția AI — apeluri" })).toBeTruthy();
    expect(screen.getByRole("figure", { name: "Pe medic" })).toBeTruthy();
  });

  it("a physician sees their own activity: no cabinet AI usage, no per-physician breakdown, no Recepția AI", () => {
    renderAt("clinic", series({ aiUsage: "own", reception: null, canExportTeamActivity: false, canExportConsents: false }));
    expect(screen.queryByRole("figure", { name: "Utilizare AI pe activități" })).toBeNull();
    expect(screen.queryByRole("figure", { name: "Tokeni AI" })).toBeNull();
    expect(screen.queryByText("Întrebări asistent")).toBeNull();
    expect(screen.getByText(/administratorul cabinetului/)).toBeTruthy();
    cleanup();
    renderAt("operational", series({ aiUsage: "own", reception: null }));
    expect(screen.queryByRole("figure", { name: "Pe medic" })).toBeNull();
    expect(screen.queryByRole("figure", { name: "Recepția AI — apeluri" })).toBeNull();
  });
});
