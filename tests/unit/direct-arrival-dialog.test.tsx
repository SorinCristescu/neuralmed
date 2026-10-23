// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DirectArrivalDialog } from "@/components/features/schedule/DirectArrivalDialog";
import { registerDirectArrival, searchPatientsForBooking } from "@/features/schedule/server/actions";

// Pacient sosit (spec #1, D7; ticket #10): the booking form without a date or
// an hour — the appointment is now — and, once booked, the forms on the spot
// through the QR or a tablet.

vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/features/schedule/server/actions", () => ({
  registerDirectArrival: vi.fn(),
  searchPatientsForBooking: vi.fn(),
}));
// The QR and the tablet hand-over are their own components, tested where
// they live; here they only show which appointment and patient they got.
vi.mock("@/components/features/onboarding/ShowFormsQrButton", () => ({
  ShowFormsQrButton: ({ appointmentId }: { appointmentId: string }) => <span>QR pentru {appointmentId}</span>,
}));
vi.mock("@/components/features/kiosk/HandOverButton", () => ({
  HandOverButton: ({ patientId, appointmentId }: { patientId: string; appointmentId: string }) => (
    <span>
      Tabletă pentru {patientId} / {appointmentId}
    </span>
  ),
}));

const elena = { id: "p-elena", fullName: "Elena Pop", phone: "+40722111222", dateOfBirth: "1985-02-01" };

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const slow = { timeout: 5_000 };

afterEach(cleanup);
beforeEach(() => {
  vi.mocked(registerDirectArrival).mockReset();
  vi.mocked(searchPatientsForBooking).mockReset();
  vi.mocked(searchPatientsForBooking).mockResolvedValue({ ok: true, patients: [elena] });
});

function openDialog() {
  render(
    <DirectArrivalDialog
      physicians={[{ id: "doc", name: "Dr. Pop", specialty: "pediatrie" }]}
      visitTypes={[{ id: "vt", name: "Consultație", specialty: "pediatrie", durationMin: 30 }]}
    >
      <button type="button">Pacient sosit</button>
    </DirectArrivalDialog>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Pacient sosit" }));
}

async function chooseElena() {
  fireEvent.change(screen.getByLabelText("Caută pacientul"), { target: { value: "pop elena" } });
  fireEvent.click(await screen.findByRole("button", { name: /Elena Pop/ }, slow));
}

const submit = () => fireEvent.click(screen.getByRole("button", { name: "Programează acum" }));

describe("Pacient sosit", () => {
  it("has no date or hour to fill in: the appointment is now", () => {
    openDialog();
    expect(screen.queryByLabelText("Data")).toBeNull();
    expect(screen.queryByLabelText("Ora")).toBeNull();
    expect(screen.queryByLabelText("Trimite formularele")).toBeNull();
    expect(screen.getByText(/^Acum/)).toBeTruthy();
  });

  it("books the patient now, then offers the QR and the tablet for that appointment", async () => {
    vi.mocked(registerDirectArrival).mockResolvedValue({ ok: true, appointmentId: "a1", patientId: "p-elena" });
    openDialog();
    await chooseElena();
    submit();
    await waitFor(() => expect(registerDirectArrival).toHaveBeenCalled(), slow);
    expect(vi.mocked(registerDirectArrival).mock.calls[0][0]).toEqual({
      visitTypeId: "vt",
      physicianId: "doc",
      patient: { patientId: "p-elena" },
    });
    expect(await screen.findByText("QR pentru a1", {}, slow)).toBeTruthy();
    expect(screen.getByText("Tabletă pentru p-elena / a1")).toBeTruthy();
  });

  it("when the physician is busy, offers today's free hours and books the one chosen", async () => {
    vi.mocked(registerDirectArrival)
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "CONFLICT",
          message: "Medicul este ocupat acum.",
          alternatives: [
            {
              physicianId: "doc",
              physicianName: "Dr. Pop",
              visitTypeId: "vt",
              startsAt: "2026-10-23T11:15:00.000Z",
              endsAt: "2026-10-23T11:45:00.000Z",
            },
          ],
        },
      })
      .mockResolvedValueOnce({ ok: true, appointmentId: "a2", patientId: "p-elena" });
    openDialog();
    await chooseElena();
    submit();
    // 11:15 UTC is 14:15 in Bucharest (summer time).
    fireEvent.click(await screen.findByRole("button", { name: "14:15" }, slow));
    await waitFor(() => expect(registerDirectArrival).toHaveBeenCalledTimes(2), slow);
    expect(vi.mocked(registerDirectArrival).mock.calls[1][0]).toMatchObject({
      patient: { patientId: "p-elena" },
      startsAt: "2026-10-23T11:15:00.000Z",
    });
    expect(await screen.findByText("QR pentru a2", {}, slow)).toBeTruthy();
  });
});
