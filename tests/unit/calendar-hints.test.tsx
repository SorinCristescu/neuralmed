// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { ChannelIcon } from "@/components/features/schedule/calendar/event-styles";
import {
  appointmentCardHint,
  stepHint,
} from "@/components/features/schedule/calendar/helpers";
import type { CalendarAppointment } from "@/components/features/schedule/calendar/types";
import { TooltipProvider } from "@/components/ui/tooltip";

// Contextual hints on the calendar (#197): what a card does in its state,
// what the arrows step by in each view, and the channel icon in Romanian.

function appt(status: CalendarAppointment["status"]): CalendarAppointment {
  return {
    id: "a",
    startsAt: "2026-11-02T09:00:00Z",
    endsAt: "2026-11-02T09:30:00Z",
    patientName: "P",
    patientRef: "r",
    patientPhone: null,
    rescheduled: false,
    forms: null,
    visitTypeId: "vt",
    visitTypeName: "V",
    status,
    channel: "staff",
    physician: { id: "d", name: "Dr", specialty: null },
  };
}

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("pointer: fine"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(cleanup);

describe("appointmentCardHint", () => {
  it("asks for the confirmation call first", () => {
    expect(appointmentCardHint(appt("booked"), "call", "hour")).toMatch(/sunați pacientul/);
  });

  it("tells a missed appointment from a marked no-show", () => {
    expect(appointmentCardHint(appt("booked"), "missed", "hour")).toMatch(/fără confirmare/);
    expect(appointmentCardHint(appt("no_show"), "missed", "hour")).toMatch(/nu s-a prezentat/);
  });

  it("offers dragging only where the view and the status allow it", () => {
    expect(appointmentCardHint(appt("booked"), null, "hour")).toMatch(/altă oră/);
    expect(appointmentCardHint(appt("confirmed"), null, "day")).toMatch(/altă zi/);
    expect(appointmentCardHint(appt("completed"), null, "hour")).not.toMatch(/trageți/);
    expect(appointmentCardHint(appt("booked"), null, null)).not.toMatch(/trageți/);
  });
});

describe("stepHint", () => {
  it("names the step of each view", () => {
    expect(stepHint("day", "previous")).toBe("Ziua anterioară");
    expect(stepHint("week", "next")).toBe("Săptămâna următoare");
    expect(stepHint("year", "previous")).toBe("Anul anterior");
    expect(stepHint("agenda", "next")).toBe("Luna următoare");
  });
});

describe("ChannelIcon", () => {
  it("is named in Romanian and explains itself in a hint", async () => {
    render(
      <TooltipProvider>
        <ChannelIcon channel="phone_ai" />
      </TooltipProvider>,
    );
    const icon = screen.getByRole("img");
    expect(icon.getAttribute("aria-label")).toMatch(/Telefon/);
    await act(async () => {
      icon.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse" }));
    });
    expect((await screen.findByRole("tooltip")).textContent).toMatch(/Recepția AI/);
  });
});
