// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CalendarProvider } from "@/components/features/schedule/calendar/context";
import { AppointmentDetailsDialog } from "@/components/features/schedule/calendar/dialogs";
import { dayParam } from "@/components/features/schedule/calendar/helpers";
import type { CalendarAppointment } from "@/components/features/schedule/calendar/types";

// /appointments?date=YYYY-MM-DD&appointment=<id> opens the calendar on that
// day with that appointment's dialog open (docs/plans/asistent-ghid-si-navigare.md, B).

vi.mock("@/features/schedule/server/actions", () => ({
  getCalendarData: vi.fn(),
  rescheduleAppointment: vi.fn(),
  bookAppointment: vi.fn(),
  cancelAppointment: vi.fn(),
  confirmAppointment: vi.fn(),
}));

afterEach(cleanup);

describe("dayParam", () => {
  it("keeps a real day and drops anything else", () => {
    expect(dayParam("2026-10-22")).toBe("2026-10-22");
    expect(dayParam("2026-02-30")).toBeNull();
    expect(dayParam("22.10.2026")).toBeNull();
    expect(dayParam(null)).toBeNull();
  });
});

const appt = (id: string, patientName: string): CalendarAppointment => ({
  id,
  startsAt: "2026-10-22T07:00:00.000Z",
  endsAt: "2026-10-22T07:30:00.000Z",
  patientName,
  patientRef: "P-1",
  patientPhone: null,
  rescheduled: false,
  forms: null,
  visitTypeId: "vt",
  visitTypeName: "Consultație",
  status: "booked",
  channel: "staff",
  physician: { id: "ph", name: "Dr. A" } as CalendarAppointment["physician"],
});

function Calendar({ focus }: { focus: string | null }) {
  const items = [appt("a1", "Ion Popescu"), appt("a2", "Maria Ionescu")];
  return (
    <CalendarProvider
      physicians={[]}
      visitTypes={[]}
      initialAppointments={items}
      initialRange={{ from: "2026-10-01T00:00:00.000Z", to: "2026-11-01T00:00:00.000Z" }}
      initialDate="2026-10-22"
      focusAppointmentId={focus}
    >
      {items.map((a) => (
        <AppointmentDetailsDialog key={a.id} appointment={a}>
          <button type="button">{a.patientName}</button>
        </AppointmentDetailsDialog>
      ))}
    </CalendarProvider>
  );
}

describe("appointment deep link", () => {
  it("opens the linked appointment's dialog, and only that one", () => {
    render(<Calendar focus="a2" />);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Maria Ionescu" })).toBeTruthy();
  });

  it("drops ?appointment= from the URL when the dialog closes", () => {
    window.history.replaceState(null, "", "/appointments?date=2026-10-22&appointment=a2");
    render(<Calendar focus="a2" />);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(window.location.search).toBe("?date=2026-10-22");
  });

  it("opens nothing without a link", () => {
    render(<Calendar focus={null} />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
