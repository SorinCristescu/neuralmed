import { describe, expect, it } from "vitest";

import { PATIENT_EVENTS } from "@/lib/demo/blueprint/activity";
import { patientEventDetail, patientEventRows } from "@/lib/demo/builders/notifications";

// The demo's bell (#180): one event of each kind, none from the future.

const instant = (at: { day: number; time: string }) => `2026-11-${String(10 + at.day).padStart(2, "0")}T${at.time}:00.000Z`;

describe("demo patient events", () => {
  it("covers every kind once", () => {
    expect(PATIENT_EVENTS.map((e) => e.kind).sort()).toEqual([
      "form_completed",
      "portal_booked",
      "portal_cancelled",
      "portal_moved",
    ]);
  });

  it("builds rows for the right physician and patient, never after now", () => {
    let n = 0;
    const now = new Date("2026-11-10T03:00:00.000Z");
    const rows = patientEventRows({
      events: PATIENT_EVENTS,
      practiceId: "pr",
      physicianId: { owner: "doc-owner", doctor: "doc-doctor" },
      patientId: new Map(PATIENT_EVENTS.map((e) => [e.patientKey, `pid-${e.patientKey}`])),
      instant,
      newId: () => `id${n++}`,
      now,
    });
    expect(rows).toHaveLength(PATIENT_EVENTS.length);
    const booked = rows.find((r) => r.kind === "portal_booked")!;
    expect(booked).toMatchObject({ practice_id: "pr", physician_id: "doc-owner", patient_id: "pid-c03" });
    // Authored for 06:40 today; the reset ran at 03:00, so it is pulled back.
    expect(new Date(booked.created_at as string).getTime()).toBeLessThan(now.getTime());
  });

  it("a move keeps both times; a form only its name", () => {
    const moved = PATIENT_EVENTS.find((e) => e.kind === "portal_moved")!;
    expect(Object.keys(patientEventDetail(moved, instant)).sort()).toEqual(["previousStartsAt", "startsAt"]);
    const form = PATIENT_EVENTS.find((e) => e.kind === "form_completed")!;
    expect(patientEventDetail(form, instant)).toEqual({ formName: "Chestionar pre-consultație" });
  });
});
