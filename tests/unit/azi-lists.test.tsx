// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ReviewQueue } from "@/components/features/dashboard/ReviewQueue";
import { TodayAppointments } from "@/components/features/dashboard/TodayAppointments";
import { parseSortDir, sortByDate, sortHref } from "@/components/features/dashboard/day-sort";

afterEach(cleanup);

// #170: Azi's two lists share one row, the draft row says „Vezi schița” on
// hover, and each list sorts by date from its header (kept in the URL).

const now = new Date("2026-10-30T12:00:00Z");
const drafts = [
  { visitId: "v1", patientName: "Ion Popescu", formName: "Notă consultație", draftReadyAt: "2026-10-30T08:00:00Z" },
  { visitId: "v2", patientName: "Ana Ionescu", formName: "Notă consultație", draftReadyAt: "2026-10-29T15:00:00Z" },
];

describe("sorting", () => {
  it("reads asc by default and desc only when asked", () => {
    expect(parseSortDir(undefined)).toBe("asc");
    expect(parseSortDir("desc")).toBe("desc");
    expect(parseSortDir("x")).toBe("asc");
  });

  it("sorts by date both ways without mutating", () => {
    const asc = sortByDate(drafts, (d) => d.draftReadyAt, "asc");
    expect(asc.map((d) => d.visitId)).toEqual(["v2", "v1"]);
    expect(sortByDate(drafts, (d) => d.draftReadyAt, "desc").map((d) => d.visitId)).toEqual(["v1", "v2"]);
    expect(drafts[0].visitId).toBe("v1");
  });

  it("flips one list's order and keeps the other's", () => {
    expect(sortHref({ programari: "desc" }, "schite", "asc")).toBe("?programari=desc&schite=desc");
    expect(sortHref({ programari: "desc", schite: "desc" }, "programari", "desc")).toBe("?schite=desc");
    expect(sortHref({}, "programari", "desc")).toBe("?");
  });
});

describe("the draft list", () => {
  it("uses the shared row, with „Vezi schița” on hover", () => {
    render(<ReviewQueue items={drafts} now={now} sort="asc" sortHref="?schite=desc" />);
    const rows = document.querySelectorAll('[data-slot="day-row"]');
    expect(rows).toHaveLength(2);
    expect(within(rows[0] as HTMLElement).getByText("Vezi schița")).toBeTruthy();
    expect(within(rows[0] as HTMLElement).getByText("Schiță")).toBeTruthy();
    expect(rows[0].getAttribute("href")).toBe("/visits/v1");
  });

  // Three lines like an appointment row (name, type, forms), so both lists'
  // rows are equally tall: the note type, then how long it has waited.
  it("puts the waiting time on its own third line", () => {
    render(<ReviewQueue items={drafts} now={now} sort="asc" sortHref="?schite=desc" />);
    const row = document.querySelector('[data-slot="day-row"]') as HTMLElement;
    expect(within(row).getByText("Notă consultație")).toBeTruthy();
    expect(within(row).queryByText(/Notă consultație ·/)).toBeNull();
    expect(within(row).getByText(/^acum /i)).toBeTruthy();
  });

  it("has a sort control in its header", () => {
    render(<ReviewQueue items={drafts} now={now} sort="asc" sortHref="?schite=desc" />);
    const link = screen.getByRole("link", { name: /Sortare după dată/ });
    expect(link.getAttribute("href")).toBe("?schite=desc");
  });

  it("hides the sort control when there is nothing to sort", () => {
    render(<ReviewQueue items={[]} now={now} sort="asc" sortHref="?schite=desc" />);
    expect(screen.queryByRole("link", { name: /Sortare după dată/ })).toBeNull();
  });
});

describe("the appointment list", () => {
  it("uses the same row, with „Vezi pacient” on hover", () => {
    render(
      <TodayAppointments
        appointments={[
          {
            id: "a1",
            patientRef: "p1",
            patientName: "Ion Popescu",
            startsAt: "2026-10-30T07:00:00Z",
            status: "confirmed",
            visitTypeName: "Consultație",
            physician: { id: "m1", name: "Dr. Pop" },
          } as never,
        ]}
        memberId="m1"
        isPhysician
      />,
    );
    const row = document.querySelector('[data-slot="day-row"]') as HTMLElement;
    expect(within(row).getByText("Vezi pacient")).toBeTruthy();
    expect(within(row).getByText("Confirmat")).toBeTruthy();
    expect(row.getAttribute("href")).toBe("/patients/p1");
  });
});
