// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { CalendarProvider, useCalendar } from "@/components/features/schedule/calendar/context";
import type { CalendarAppointment } from "@/components/features/schedule/calendar/types";
import { rescheduleAppointment } from "@/features/schedule/server/actions";

// Ticket #3 through the calendar itself: a member in New York sees the
// 10:00 Bucharest appointment at 10:00 and a drag to 11:00 sends 11:00
// Romania time. 23 Oct 2026: Bucharest UTC+3, New York UTC-4.

vi.mock("@/features/schedule/server/actions", () => ({
  getCalendarData: vi.fn(async () => ({ ok: true, appointments: [], cancelled: [] })),
  rescheduleAppointment: vi.fn(async () => ({ ok: true })),
  bookAppointment: vi.fn(),
  cancelAppointment: vi.fn(),
  confirmAppointment: vi.fn(),
}));

const original = process.env.TZ;
beforeAll(() => {
  process.env.TZ = "America/New_York";
});
afterAll(() => {
  process.env.TZ = original;
});
afterEach(cleanup);

const appointment: CalendarAppointment = {
  id: "a1",
  startsAt: "2026-10-23T07:00:00.000Z",
  endsAt: "2026-10-23T07:30:00.000Z",
  patientName: "Ion Popescu",
  patientRef: "P-1",
  patientPhone: null,
  rescheduled: false,
  forms: null,
  visitTypeId: "vt",
  visitTypeName: "Consultație",
  status: "booked",
  channel: "staff",
  physician: { id: "ph", name: "Dr. A" } as CalendarAppointment["physician"],
};

type Calendar = ReturnType<typeof useCalendar>;
const probe: { current: Calendar | null } = { current: null };
const keep = (calendar: Calendar) => {
  probe.current = calendar;
};
function Probe({ onCalendar }: { onCalendar: (calendar: Calendar) => void }) {
  const calendar = useCalendar();
  React.useEffect(() => onCalendar(calendar));
  return null;
}

function renderCalendar() {
  render(
    <CalendarProvider
      physicians={[]}
      visitTypes={[]}
      initialAppointments={[appointment]}
      initialRange={{ from: "2026-09-27T21:00:00.000Z", to: "2026-11-08T22:00:00.000Z" }}
      initialDate="2026-10-23"
    >
      <Probe onCalendar={keep} />
    </CalendarProvider>,
  );
}

describe("calendar in another browser time zone", () => {
  it("shows the appointment at its Romania time", () => {
    renderCalendar();
    expect(probe.current!.appointments[0].startsAt).toBe("2026-10-23T10:00:00");
    expect(probe.current!.appointments[0].endsAt).toBe("2026-10-23T10:30:00");
  });

  it("a drag to the 11:00 row sends 11:00 Romania time", async () => {
    renderCalendar();
    probe.current!.moveAppointment(probe.current!.appointments[0], new Date(2026, 9, 23, 11, 0));
    await waitFor(() => expect(rescheduleAppointment).toHaveBeenCalled());
    expect(vi.mocked(rescheduleAppointment).mock.calls[0][0]).toEqual({
      appointmentId: "a1",
      startsAt: "2026-10-23T11:00:00",
    });
  });
});
