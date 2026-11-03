import { describe, expect, it } from "vitest";

import { isUpcoming } from "@/components/features/portal/shell/pieces";
import type { PortalAppointment } from "@/features/portal/server/appointments";

// The portal's «next» Programare: a Teleconsultație stays there while its way
// in is open, 30 minutes past its end (#95, found on the demo).

const appt = (modality: "office" | "video"): PortalAppointment => ({
  id: "a",
  patientId: "p",
  practiceName: "Demo",
  physicianName: "Dr. Ana Pop",
  visitTypeName: "Teleconsultație cardiologie",
  startsAt: "2026-11-03T14:00:00Z",
  endsAt: "2026-11-03T14:30:00Z",
  status: "confirmed",
  modality,
  canConfirm: false,
  canChange: false,
});

const at = (iso: string) => new Date(iso).getTime();

describe("isUpcoming", () => {
  it("keeps a Teleconsultație while its call can still be entered", () => {
    expect(isUpcoming(appt("video"), at("2026-11-03T14:45:00Z"))).toBe(true);
    expect(isUpcoming(appt("video"), at("2026-11-03T15:00:00Z"))).toBe(true);
    expect(isUpcoming(appt("video"), at("2026-11-03T15:01:00Z"))).toBe(false);
  });

  it("drops a cabinet visit once it ended", () => {
    expect(isUpcoming(appt("office"), at("2026-11-03T14:30:00Z"))).toBe(true);
    expect(isUpcoming(appt("office"), at("2026-11-03T14:31:00Z"))).toBe(false);
  });
});
