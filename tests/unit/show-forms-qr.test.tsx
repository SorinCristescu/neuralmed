// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const showFormsQr = vi.fn();
vi.mock("@/features/onboarding/server/form-qr-actions", () => ({
  showFormsQr: (input: unknown) => showFormsQr(input),
}));

import { ShowFormsQrButton } from "@/components/features/onboarding/ShowFormsQrButton";

// «Arată codul QR» (plan Pas 6): the front desk shows a 10-minute code for one
// appointment; the tablet scans it, or the patient opens it on the phone.

const APPOINTMENT = "6f1d2c3b-4a5e-4f60-8172-938a4b5c6d7e";

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date("2026-10-22T10:00:00Z"));
  showFormsQr.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function open() {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Arată codul QR" }));
  });
}

describe("ShowFormsQrButton", () => {
  it("asks for a code for this appointment and shows it with its lifetime", async () => {
    showFormsQr.mockResolvedValue({
      ok: true,
      data: { qr: "data:image/png;base64,AAA", url: "https://app/f/k", expiresAt: "2026-10-22T10:10:00Z" },
    });
    render(<ShowFormsQrButton appointmentId={APPOINTMENT} />);
    await open();

    expect(showFormsQr).toHaveBeenCalledWith({ appointmentId: APPOINTMENT });
    const img = screen.getByRole("img", { name: /Cod QR/ });
    expect(img.getAttribute("src")).toBe("data:image/png;base64,AAA");
    expect(screen.getByText(/Expiră în 10:00/)).toBeTruthy();
    expect(screen.getByText(/Scanează codul/)).toBeTruthy();
  });

  it("when the 10 minutes pass, the code is hidden and a new one can be made", async () => {
    showFormsQr.mockResolvedValue({
      ok: true,
      data: { qr: "data:image/png;base64,AAA", url: "https://app/f/k", expiresAt: "2026-10-22T10:10:00Z" },
    });
    render(<ShowFormsQrButton appointmentId={APPOINTMENT} />);
    await open();
    await act(async () => {
      vi.advanceTimersByTime(10 * 60_000 + 1000);
    });
    expect(screen.queryByRole("img", { name: /Cod QR/ })).toBeNull();
    expect(screen.getByText("Codul a expirat.")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Generează alt cod" }));
    });
    expect(showFormsQr).toHaveBeenCalledTimes(2);
  });

  it("says why when there is no code to show", async () => {
    showFormsQr.mockResolvedValue({
      ok: false,
      message: "Pacientul nu are formulare de completat pentru această programare.",
    });
    render(<ShowFormsQrButton appointmentId={APPOINTMENT} />);
    await open();
    expect(screen.getByRole("alert").textContent).toContain("nu are formulare de completat");
  });
});
