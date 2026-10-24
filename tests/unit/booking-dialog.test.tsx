// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CalendarProvider } from "@/components/features/schedule/calendar/context";
import { QuickBookDialog } from "@/components/features/schedule/calendar/dialogs";
import { bookAppointment, searchPatientsForBooking } from "@/features/schedule/server/actions";

// Ticket #7 (spec #1, D4): the booking dialog starts with a search of the
// cabinet's patients; a new patient takes Câmpurile minime (the email
// included, #75); a phone that
// belongs to someone else asks «E aceeași persoană?».

vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/features/schedule/server/actions", () => ({
  getCalendarData: vi.fn(async () => ({ ok: true, appointments: [], cancelled: [] })),
  rescheduleAppointment: vi.fn(),
  bookAppointment: vi.fn(),
  cancelAppointment: vi.fn(),
  confirmAppointment: vi.fn(),
  searchPatientsForBooking: vi.fn(),
}));

const elena = { id: "p-elena", fullName: "Elena Pop", phone: "+40722111222", dateOfBirth: "1985-02-01" };

// Radix (Select, Switch) measures elements; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

// The search waits 250 ms after typing; under a full parallel run that and
// Radix's mount can pass the default 1 s wait.
const slow = { timeout: 5_000 };

afterEach(cleanup);
beforeEach(() => {
  vi.mocked(bookAppointment).mockReset();
  vi.mocked(searchPatientsForBooking).mockReset();
  vi.mocked(searchPatientsForBooking).mockResolvedValue({ ok: true, patients: [elena] });
});

function openDialog() {
  render(
    <CalendarProvider
      physicians={[{ id: "doc", name: "Dr. Pop", specialty: "pediatrie" }]}
      visitTypes={[{ id: "vt", name: "Consultație", specialty: "pediatrie", durationMin: 30 }]}
      initialAppointments={[]}
      initialRange={{ from: "2026-10-01T00:00:00.000Z", to: "2026-11-01T00:00:00.000Z" }}
      initialDate="2026-10-23"
    >
      <QuickBookDialog startDate={new Date(2026, 9, 26, 12)} startTime={{ hour: 10, minute: 0 }}>
        <button type="button">Programare nouă</button>
      </QuickBookDialog>
    </CalendarProvider>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Programare nouă" }));
}

const submit = () => fireEvent.click(screen.getByRole("button", { name: "Programează" }));

describe("booking dialog", () => {
  it("books the patient found by the search", async () => {
    vi.mocked(bookAppointment).mockResolvedValue({ ok: true, appointmentId: "a1", patientId: "p1" });
    openDialog();
    fireEvent.change(screen.getByLabelText("Caută pacientul"), { target: { value: "pop elena" } });
    fireEvent.click(await screen.findByRole("button", { name: /Elena Pop/ }, slow));
    submit();
    await waitFor(() => expect(bookAppointment).toHaveBeenCalled(), slow);
    expect(vi.mocked(bookAppointment).mock.calls[0][0]).toMatchObject({
      patient: { patientId: "p-elena" },
      startsAt: "2026-10-26T10:00:00",
      sendForms: true,
    });
  });

  it("Enter in the search chooses the first match and never books", async () => {
    openDialog();
    const search = screen.getByLabelText("Caută pacientul");
    fireEvent.change(search, { target: { value: "elena" } });
    await screen.findByRole("button", { name: /Elena Pop/ }, slow);
    fireEvent.keyDown(search, { key: "Enter" });
    expect(await screen.findByRole("button", { name: /Alegeți alt pacient/ }, slow)).toBeTruthy();
    expect(bookAppointment).not.toHaveBeenCalled();
  });

  it("asks «E aceeași persoană?» for a new patient on someone else's phone, then books a new one", async () => {
    vi.mocked(bookAppointment)
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "CONFIRM_PATIENT", message: "Pe acest număr există deja:", reason: "same-phone", candidates: [elena] },
      })
      .mockResolvedValueOnce({ ok: true, appointmentId: "a2", patientId: "p1" });
    openDialog();
    fireEvent.change(screen.getByLabelText("Caută pacientul"), { target: { value: "Maria Pop" } });
    fireEvent.click(screen.getByRole("button", { name: /Pacient nou/ }));
    // The search text starts the new patient's name.
    expect(screen.getByLabelText("Prenume")).toHaveProperty("value", "Maria");
    expect(screen.getByLabelText("Nume")).toHaveProperty("value", "Pop");
    fireEvent.change(screen.getByLabelText("Telefon"), { target: { value: "0722 111 222" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "maria.pop@example.ro" } });
    fireEvent.click(screen.getByRole("switch", { name: "Trimite formularele" }));
    submit();

    expect(await screen.findByText("E aceeași persoană?", {}, slow)).toBeTruthy();
    expect(screen.getByText("Pe acest număr există deja:")).toBeTruthy();
    expect(screen.getByText("Elena Pop")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Nu, pacient nou" }));
    await waitFor(() => expect(bookAppointment).toHaveBeenCalledTimes(2), slow);
    expect(vi.mocked(bookAppointment).mock.calls[1][0]).toMatchObject({
      patient: { firstName: "Maria", familyName: "Pop", phone: "0722 111 222", email: "maria.pop@example.ro", confirmedNew: true },
      sendForms: false,
    });
  });

  it("«Da, e aceeași persoană» books the existing patient, with the «Fără email» typed for the new one", async () => {
    vi.mocked(bookAppointment)
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "CONFIRM_PATIENT", message: "Pe acest număr există deja:", reason: "same-phone", candidates: [elena] },
      })
      .mockResolvedValueOnce({ ok: true, appointmentId: "a3", patientId: "p1" });
    openDialog();
    fireEvent.click(screen.getByRole("button", { name: /Pacient nou/ }));
    fireEvent.change(screen.getByLabelText("Prenume"), { target: { value: "Elena" } });
    fireEvent.change(screen.getByLabelText("Nume"), { target: { value: "Pop-Ionescu" } });
    fireEvent.change(screen.getByLabelText("Telefon"), { target: { value: "0722111222" } });
    fireEvent.click(screen.getByLabelText(/Fără email/));
    fireEvent.change(screen.getByLabelText("Motivul"), { target: { value: "Nu are email" } });
    submit();
    fireEvent.click(await screen.findByRole("button", { name: "Da, e aceeași persoană" }, slow));
    await waitFor(() => expect(bookAppointment).toHaveBeenCalledTimes(2), slow);
    expect(vi.mocked(bookAppointment).mock.calls[1][0]).toMatchObject({
      patient: { patientId: "p-elena", email: null, noEmail: true, noEmailReason: "Nu are email" },
    });
  });
});
