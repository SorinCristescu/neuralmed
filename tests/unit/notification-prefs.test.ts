import { describe, expect, it } from "vitest";

import { mergePrefs } from "../../src/features/notifications/prefs-schema";
import { DEFAULT_PREFS, isUpcoming } from "../../src/features/notifications/types";

// mergePrefs runs on BOTH sides of the database — every read and every write
// passes through it (features/notifications/server/prefs.ts). These tests pin
// the two properties that gives us: a stored blob can never break a page load,
// and the life-safety invariant can never be written away.

describe("mergePrefs", () => {
  it("returns the code defaults for a member with no saved prefs", () => {
    expect(mergePrefs({})).toEqual(DEFAULT_PREFS);
  });

  it("never throws on a corrupt or non-object blob", () => {
    expect(mergePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(mergePrefs("garbage")).toEqual(DEFAULT_PREFS);
    expect(mergePrefs(42)).toEqual(DEFAULT_PREFS);
    expect(mergePrefs(undefined)).toEqual(DEFAULT_PREFS);
  });

  it("fills in a newly added type without disturbing the stored ones", () => {
    // What a row written before draft_ready/appointment_upcoming existed looks
    // like: the five task sources only. No backfill migration should be needed.
    const legacy = {
      reception_handoff: { inApp: false, push: false, spoken: false },
      urgency_triage: { inApp: true, push: true, spoken: false },
      followup_urgent: { inApp: false, push: true, spoken: false },
      followup_attention: { inApp: true, push: false, spoken: false },
      patient_recall: { inApp: false, push: false, spoken: true },
    };
    const merged = mergePrefs(legacy);

    expect(merged.reception_handoff).toEqual(legacy.reception_handoff);
    expect(merged.patient_recall).toEqual(legacy.patient_recall);
    expect(merged.draft_ready).toEqual(DEFAULT_PREFS.draft_ready);
    expect(merged.appointment_upcoming).toEqual(
      DEFAULT_PREFS.appointment_upcoming,
    );
  });

  it("forces the 112 alert back on in-app, however it was stored", () => {
    const merged = mergePrefs({
      urgency_triage: { inApp: false, push: false, spoken: false },
    });
    // The one channel a member may not silence…
    expect(merged.urgency_triage.inApp).toBe(true);
    // …while push stays exactly as chosen: only in-app is forced.
    expect(merged.urgency_triage.push).toBe(false);
  });

  it("drops a whole key back to defaults when any field is invalid", () => {
    for (const bad of [0, 9999, "ten", null, -5, 10.5]) {
      const merged = mergePrefs({
        appointment_upcoming: {
          inApp: true,
          push: false,
          spoken: false,
          leadMinutes: bad,
        },
        patient_recall: { inApp: false, push: false, spoken: false },
      });
      expect(merged.appointment_upcoming).toEqual(
        DEFAULT_PREFS.appointment_upcoming,
      );
      // A bad key must not take its neighbours down with it.
      expect(merged.patient_recall.inApp).toBe(false);
    }
  });

  it("defaults the audible reminder to off", () => {
    // A clinical app must not start making noise on its own after an update.
    expect(mergePrefs({}).sound).toEqual({
      enabled: false,
      intervalMinutes: 15,
    });
  });

  it("keeps the sound settings alongside the type matrix", () => {
    const merged = mergePrefs({
      sound: { enabled: true, intervalMinutes: 5 },
      patient_recall: { inApp: false, push: false, spoken: false },
    });
    expect(merged.sound).toEqual({ enabled: true, intervalMinutes: 5 });
    expect(merged.patient_recall.inApp).toBe(false);
    // `sound` is not a notification type and must not be treated as one.
    expect(merged.draft_ready).toEqual(DEFAULT_PREFS.draft_ready);
  });

  it("falls back when the sound interval is out of range or junk", () => {
    for (const bad of [0, 121, "five", null, 2.5]) {
      const merged = mergePrefs({
        sound: { enabled: true, intervalMinutes: bad },
      });
      // The whole key resets, so `enabled` cannot survive with a broken
      // interval and leave a timer running at an unintended cadence.
      expect(merged.sound).toEqual(DEFAULT_PREFS.sound);
    }
  });

  it("keeps a valid lead time inside the allowed range", () => {
    const merged = mergePrefs({
      appointment_upcoming: {
        inApp: true,
        push: false,
        spoken: false,
        leadMinutes: 30,
      },
    });
    expect(merged.appointment_upcoming.leadMinutes).toBe(30);
  });
});

describe("isUpcoming", () => {
  const now = new Date("2026-07-28T09:00:00.000Z");
  const at = (ms: number) => new Date(now.getTime() + ms);

  it("excludes an appointment that has already started", () => {
    // "Upcoming" must not mean "in progress" — the consultation is happening,
    // and warning about it would be noise on top of the doctor's own screen.
    expect(isUpcoming(now, now, 10)).toBe(false);
    expect(isUpcoming(at(-1), now, 10)).toBe(false);
    expect(isUpcoming(at(-60_000), now, 10)).toBe(false);
  });

  it("includes everything from the next millisecond to the lead time", () => {
    expect(isUpcoming(at(1), now, 10)).toBe(true);
    expect(isUpcoming(at(5 * 60_000), now, 10)).toBe(true);
    expect(isUpcoming(at(10 * 60_000), now, 10)).toBe(true);
  });

  it("excludes anything past the lead time", () => {
    expect(isUpcoming(at(10 * 60_000 + 1), now, 10)).toBe(false);
    expect(isUpcoming(at(60 * 60_000), now, 10)).toBe(false);
  });

  it("honours a changed lead time", () => {
    const in30 = at(30 * 60_000);
    expect(isUpcoming(in30, now, 10)).toBe(false);
    expect(isUpcoming(in30, now, 60)).toBe(true);
  });

  it("accepts an ISO string, as the calendar query returns", () => {
    expect(isUpcoming(at(5 * 60_000).toISOString(), now, 10)).toBe(true);
  });

  it("treats an unparseable date as not upcoming", () => {
    expect(isUpcoming("not a date", now, 10)).toBe(false);
  });
});
