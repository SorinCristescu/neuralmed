import { describe, expect, it } from "vitest";

import { isValidCnp } from "@/lib/cnp";
import { blueprintIcd10Codes, buildBlueprint, SCRIBE_CASES, SEEN_TODAY, type Blueprint } from "@/lib/demo/blueprint";
import { addDays, bucharestNow, instantOf, minutesOf, shiftText } from "@/lib/demo/blueprint/dates";
import { demoTeleconsultSlot, demoTeleconsultStarts, refKey } from "@/lib/demo/blueprint/calendar";
import { DEMO_TELECONSULTS, teleRef } from "@/lib/demo/blueprint";
import { callWindow } from "@/features/telemedicine/call-window";
import { DEMO_ICD10 } from "@/lib/demo/blueprint/icd10";
import { demoCnp, demoPhone } from "@/lib/demo/blueprint/identity";
import { MESSAGE_MAX, STANDARD_REPLY } from "@/features/messages/messages";

// The demo blueprint is pure data: the same `today` must give the same
// cabinet, every identity must be valid, every code must exist.

const WEDNESDAY_MORNING = new Date("2026-10-21T07:30:00Z"); // 10:30 Bucharest

/** Two weeks of mornings, middays and late evenings — weekends included. */
const TODAYS: Date[] = Array.from({ length: 14 }, (_, d) =>
  ["05:00", "10:15", "21:40"].map((t) => new Date(`${addDays("2026-11-02", d)}T${t}:00Z`)),
).flat();

const identities = (b: Blueprint, slot: number) =>
  [...b.patients, ...b.agenda].map((p) => ({
    cnas: p.cnas,
    cnp: demoCnp({ dob: addDays(b.todayDate, p.dob), sex: p.sex, cnas: p.cnas, slot }),
    phone: demoPhone(slot, p.index),
  }));

describe("demo blueprint", () => {
  it("is deterministic: the same today gives the same blueprint", () => {
    expect(buildBlueprint(new Date(WEDNESDAY_MORNING))).toEqual(buildBlueprint(new Date(WEDNESDAY_MORNING)));
    for (const today of TODAYS.slice(0, 6)) {
      expect(buildBlueprint(today)).toEqual(buildBlueprint(new Date(today.getTime())));
    }
  });

  it("has 54 documented patients: 27 cardiology for the owner, 27 family medicine for the doctor", () => {
    const b = buildBlueprint(WEDNESDAY_MORNING);
    expect(b.patients).toHaveLength(54);
    expect(b.agenda).toHaveLength(0);
    expect(b.patients.filter((p) => p.physician === "owner")).toHaveLength(27);
    expect(b.patients.filter((p) => p.physician === "doctor")).toHaveLength(27);
    // A complete Fișă for everyone: treatments, labs, documents, history.
    for (const p of b.patients) {
      // Treatments: ongoing medication, supplements, or a prescription.
      expect(p.meds.length + p.supplements.length + p.visits.flatMap((v) => v.rx).length, p.key).toBeGreaterThanOrEqual(1);
      expect(p.labs.length, p.key).toBeGreaterThanOrEqual(1);
      expect(p.issued.length, p.key).toBeGreaterThanOrEqual(1);
      expect(p.history.length, p.key).toBeGreaterThanOrEqual(3);
    }
    // Every patient is in the calendar, nobody more than 3 times in the window.
    const inWindow = b.appointments.filter((a) => a.at.day >= b.previousWorkday);
    const keys = new Set(b.appointments.flatMap((a) => (a.patient.kind === "profile" ? [a.patient.key] : [])));
    expect(keys.size).toBe(54);
    const perPatient = new Map<string, number>();
    for (const a of inWindow) {
      const k = refKey(a.patient);
      perPatient.set(k, (perPatient.get(k) ?? 0) + 1);
    }
    expect(Math.max(...perPatient.values())).toBeLessThanOrEqual(3);
    // A first-time patient (no consultation of ours yet) is only ever a
    // scribe case whose recorded visit is that first consultation.
    const firstVisits = new Set<string>(
      SCRIBE_CASES.filter((c) => c.visitType === "cardio_consult").map((c) => c.patientKey),
    );
    for (const p of b.patients) {
      expect(p.visits.length, p.key).toBeGreaterThanOrEqual(firstVisits.has(p.key) ? 0 : 1);
      expect(p.visits.length, p.key).toBeLessThanOrEqual(4);
      // Every consultation is in the past.
      for (const v of p.visits) expect(v.at.day, p.key).toBeLessThan(0);
    }
  });

  it("gives every patient a checksum-valid CNP in the fake county range, of its CNAS class", () => {
    const b = buildBlueprint(WEDNESDAY_MORNING);
    for (const slot of [0, 1, 2, 17, 250]) {
      const ids = identities(b, slot);
      for (const id of ids) {
        expect(isValidCnp(id.cnp), id.cnp).toBe(true);
        expect(Number(id.cnp.slice(7, 9)), id.cnp).toBeGreaterThanOrEqual(80);
        const last = Number(id.cnp.at(-1));
        if (id.cnas === "error") expect(last).toBe(0);
        else if (id.cnas === "insured") expect(last % 2 === 0 && last !== 0).toBe(true);
        else expect(last % 2).toBe(1);
      }
      expect(new Set(ids.map((i) => i.cnp)).size).toBe(ids.length);
      expect(new Set(ids.map((i) => i.phone)).size).toBe(ids.length);
    }
    // Exactly one documented patient answers the CNAS simulator with a fault;
    // both insured and not-insured answers are represented.
    const classes = b.patients.map((p) => p.cnas);
    expect(classes.filter((c) => c === "error")).toHaveLength(1);
    expect(classes).toContain("uninsured");
    expect(classes).toContain("insured");
  });

  it("never reuses a CNP or a phone across cabinets (slots)", () => {
    const b = buildBlueprint(WEDNESDAY_MORNING);
    const seen = new Set<string>();
    for (let slot = 0; slot < 20; slot++) {
      for (const id of identities(b, slot)) {
        expect(seen.has(id.cnp)).toBe(false);
        expect(seen.has(id.phone)).toBe(false);
        seen.add(id.cnp);
        seen.add(id.phone);
      }
    }
    expect(demoPhone(0, 0)).toBe("+40700000010");
    expect(demoPhone(0, 19)).toBe("+40700000029");
  });

  it("uses only allow-listed ICD-10 codes", () => {
    const codes = blueprintIcd10Codes(buildBlueprint(WEDNESDAY_MORNING));
    expect(codes.length).toBeGreaterThan(20);
    for (const code of codes) expect(Object.keys(DEMO_ICD10), code).toContain(code);
    expect(codes).not.toContain("I48.0");
  });

  it("keeps the calendar honest on any day and at any hour", () => {
    for (const today of TODAYS) {
      const b = buildBlueprint(today);
      const now = today.getTime();
      const label = today.toISOString();
      // No physician double-booked (the GiST exclusion ignores cancelled).
      for (const physician of ["owner", "doctor"] as const) {
        const live = b.appointments
          .filter((a) => a.physician === physician && a.status !== "cancelled")
          .map((a) => {
            const start = instantOf(b.todayDate, a.at).getTime();
            return [start, start + a.durationMin * 60_000] as const;
          })
          .sort((x, y) => x[0] - y[0]);
        for (let i = 1; i < live.length; i++) expect(live[i][0], label).toBeGreaterThanOrEqual(live[i - 1][1]);
      }
      // Nothing booked in the past; nothing confirmed before today.
      for (const a of b.appointments) {
        const start = instantOf(b.todayDate, a.at).getTime();
        if (start < now) expect(a.status, `${label} ${a.ref}`).not.toBe("booked");
        if (a.at.day < 0) expect(a.status, `${label} ${a.ref}`).not.toBe("confirmed");
      }
      // No patient twice on one day.
      const perDay = new Set<string>();
      for (const a of b.appointments) {
        const who = refKey(a.patient);
        const k = `${who}|${a.at.day}`;
        expect(perDay.has(k), `${label} ${k}`).toBe(false);
        perDay.add(k);
      }
      // The scribe patients are seen today, by their own physician, and
      // only today: the recording is their whole story in the window.
      for (const s of [...SCRIBE_CASES, ...SEEN_TODAY]) {
        const todays = b.appointments.filter(
          (a) => a.patient.kind === "profile" && a.patient.key === s.patientKey && a.at.day === 0,
        );
        expect(todays, `${label} ${s.patientKey}`).toHaveLength(1);
        const others = b.appointments.filter(
          (x) => x.patient.kind === "profile" && x.patient.key === s.patientKey && x.at.day !== 0 && x.at.day >= b.previousWorkday,
        );
        expect(others, `${label} ${s.patientKey}`).toEqual([]);
        expect(todays[0].physician).toBe(s.physician);
        // Later than now whenever the day still has room.
        if (bucharestNow(today).minute < minutesOf("13:00")) {
          expect(instantOf(b.todayDate, todays[0].at).getTime(), label).toBeGreaterThan(now);
        }
      }
      // Today and every working day of the next 9 have appointments.
      const days = new Set(b.appointments.map((a) => a.at.day));
      expect(days.has(0)).toBe(true);
      for (let d = 1; d <= 9; d++) {
        const wd = new Date(`${addDays(b.todayDate, d)}T12:00:00Z`).getUTCDay();
        if (wd >= 1 && wd <= 5) expect(days.has(d), `${label} +${d}`).toBe(true);
      }
    }
  }, 60_000); // builds the blueprint for many days and hours

  it("puts Dr. Ana Pop's Teleconsultație of the day in an open call during the video hours", () => {
    for (const today of TODAYS) {
      const b = buildBlueprint(today);
      const label = today.toISOString();
      const tele = b.appointments.find((a) => a.ref === teleRef(DEMO_TELECONSULTS.today.patientKey));
      expect(tele, label).toBeDefined();
      expect(tele!.at.day).toBe(0);
      expect(tele!.physician).toBe("owner");
      expect(tele!.visitType).toBe("cardio_tele");
      const minute = bucharestNow(today).minute;
      if (minute >= minutesOf("08:00") && minute < minutesOf("18:30")) {
        const startsAt = instantOf(b.todayDate, tele!.at);
        const endsAt = new Date(startsAt.getTime() + tele!.durationMin * 60_000);
        expect(callWindow({ startsAt, endsAt }, today), label).toBe("open");
      }
      // Held yesterday (a working day) and booked ahead.
      expect(b.appointments.find((a) => a.ref === teleRef(DEMO_TELECONSULTS.held.patientKey))?.at.day, label).toBe(b.previousWorkday);
      expect(b.appointments.find((a) => a.ref === teleRef(DEMO_TELECONSULTS.upcoming.patientKey))?.at.day, label).toBeGreaterThan(0);
    }
  });

  it("gives Dr. Ana Pop video hours: the cabinet's, then video only until 19:00", () => {
    const b = buildBlueprint(WEDNESDAY_MORNING);
    const owner = b.availability.filter((a) => a.physician === "owner" && a.weekday === 3);
    expect(owner).toEqual([
      expect.objectContaining({ start: "08:00", end: "16:00", modality: "both" }),
      expect.objectContaining({ start: "16:00", end: "19:00", modality: "video" }),
    ]);
    expect(b.availability.filter((a) => a.physician === "doctor").every((a) => a.modality === "office")).toBe(true);
    expect(b.visitTypes.filter((v) => v.modality === "video").map((v) => v.key)).toEqual(["cardio_tele"]);
  });

  it("finds the slot whose call is open now, inside the video hours only", () => {
    expect(demoTeleconsultSlot(minutesOf("10:05"), 30)).toBe(minutesOf("10:00"));
    expect(demoTeleconsultSlot(minutesOf("10:21"), 30)).toBe(minutesOf("10:30")); // opens at 10:20
    expect(demoTeleconsultSlot(minutesOf("07:49"), 30)).toBeNull();
    expect(demoTeleconsultSlot(minutesOf("07:50"), 30)).toBe(minutesOf("08:00"));
    expect(demoTeleconsultSlot(minutesOf("18:25"), 30)).toBe(minutesOf("18:30"));
    expect(demoTeleconsultSlot(minutesOf("18:50"), 30)).toBe(minutesOf("18:30"));
    expect(demoTeleconsultSlot(minutesOf("19:25"), 30)).toBe(minutesOf("18:30"));
    expect(demoTeleconsultSlot(minutesOf("19:30"), 30)).toBeNull();
  });

  it("offers every start with an open call, the grid first, then the gaps off it", () => {
    const at = (t: string) => minutesOf(t);
    const starts = demoTeleconsultStarts(at("15:48"), 30);
    expect(starts.slice(0, 2)).toEqual([at("15:30"), at("15:00")]);
    expect(starts).toContain(at("15:50")); // after a 15:30–15:50 visit
    expect(starts).toContain(at("14:50"));
    expect(starts).not.toContain(at("14:45")); // its call closed at 15:45
    expect(starts).not.toContain(at("16:00")); // opens at 15:50
    for (const m of starts) {
      expect(callWindow({ startsAt: new Date(m * 60_000), endsAt: new Date((m + 30) * 60_000) }, new Date(at("15:48") * 60_000))).toBe("open");
    }
    expect(demoTeleconsultStarts(at("07:00"), 30)).toEqual([]);
    expect(demoTeleconsultStarts(at("19:40"), 30)).toEqual([]);
  });

  it("fills a working day to about half", () => {
    const b = buildBlueprint(WEDNESDAY_MORNING);
    const ownerSlots = 16; // 08:00–16:00, 30-minute grid
    const ownerToday = b.appointments.filter((a) => a.physician === "owner" && a.at.day === 0 && a.status !== "cancelled");
    expect(ownerToday.length / ownerSlots).toBeGreaterThan(0.3);
    expect(ownerToday.length / ownerSlots).toBeLessThan(0.6);
  });

  it("re-dates dates written inside the stories", () => {
    expect(shiftText("Profil lipidic din 05.10.2025", 14)).toBe("Profil lipidic din 19.10.2025");
    expect(shiftText("La consultația din 8 iulie 2026", 28)).toBe("La consultația din 5 august 2026");
    expect(shiftText("Analizele din 4 iulie arată", 7)).toBe("Analizele din 11 iulie arată");
    expect(shiftText("sevraj din ianuarie 2026; HTA din 2012", 21)).toBe("sevraj din februarie 2026; HTA din 2012");
    const b = buildBlueprint(WEDNESDAY_MORNING);
    // The legacy stories carry their names into the text: none survive.
    const text = JSON.stringify(b.patients);
    for (const old of ["Alexandru Ciobanu", "Elena Rusu", "Ioana Neagu", "Mihai Enache", "Cristian Barbu", "Ana Constantin"]) {
      expect(text).not.toContain(old);
    }
  });
});

describe("demo Mesaje (#90 on the demo)", () => {
  const b = buildBlueprint(WEDNESDAY_MORNING);

  it("opens every thread with the Pacient, on documented patients only", () => {
    const keys = new Set(b.patients.map((p) => p.key));
    expect(b.messages.length).toBeGreaterThanOrEqual(4);
    for (const t of b.messages) {
      expect(keys.has(t.patientKey), t.patientKey).toBe(true);
      expect(t.messages[0].from).toBe("patient");
    }
  });

  it("shows the Recepție unread Mesaje and the Răspuns standard", () => {
    const all = b.messages.flatMap((t) => t.messages);
    expect(all.some((m) => m.from === "patient" && !m.read)).toBe(true);
    expect(all.filter((m) => m.from === "practice" && m.body === STANDARD_REPLY)).toHaveLength(1);
  });

  it("keeps every Mesaj administrative-length and in order", () => {
    for (const t of b.messages) {
      for (const m of t.messages) expect(m.body.trim().length).toBeLessThanOrEqual(MESSAGE_MAX);
      const at = t.messages.map((m) => instantOf(b.todayDate, m.at).getTime());
      expect(at).toEqual([...at].sort((x, y) => x - y));
    }
  });
});
