import { addDays, isWorkday, minutesOf, timeOf } from "@/lib/demo/blueprint/dates";
import type { Prng } from "@/lib/demo/blueprint/prng";
import type { DemoAt, DemoPhysicianKey } from "@/lib/demo/blueprint/types";

// The demo calendar: visit types, working hours and appointments.
//
//   - Mon–Fri 08:00–16:00 for both physicians (tier1.member_availability);
//   - the previous working day (history: where the two draft_ready visits
//     sit) and today + the next 9 days, filled to about FILL of each
//     physician's grid;
//   - before "now": completed (or confirmed when it is still running) —
//     never `booked` in the past; after "now": booked/confirmed, a few
//     cancelled further out;
//   - no physician double-booked (the GiST exclusion constraint), no patient
//     twice on the same day.

export const WORK_START = "08:00";
export const WORK_END = "16:00";
export const FILL = 0.5;
/** The calendar runs from today to today + LAST_DAY. */
export const LAST_DAY = 9;
/** Most bookings one agenda patient gets in the two-week window. */
export const AGENDA_MAX_VISITS = 3;

/** Grid step per physician: cardiology 30 min, family medicine 20 min. */
export const GRID_MIN: Record<DemoPhysicianKey, number> = { owner: 30, doctor: 20 };

export type VisitTypeKey =
  | "cardio_consult"
  | "cardio_control"
  | "cardio_echo"
  | "cardio_stress"
  | "cardio_tele"
  | "mf_consult"
  | "mf_chronic"
  | "mf_vaccine";

export type DemoVisitType = {
  key: VisitTypeKey;
  physician: DemoPhysicianKey;
  name: string;
  /** tier1.specialty code. */
  specialty: string;
  durationMin: number;
  priceCents: number;
  /** A Teleconsultație (tier1.visit_types.modality 'video'); office otherwise. */
  modality?: "video";
};

export const VISIT_TYPES: DemoVisitType[] = [
  { key: "cardio_consult", physician: "owner", name: "Consultație cardiologie", specialty: "cardiologie", durationMin: 30, priceCents: 30000 },
  { key: "cardio_control", physician: "owner", name: "Control cardiologie", specialty: "cardiologie", durationMin: 20, priceCents: 20000 },
  { key: "cardio_echo", physician: "owner", name: "Ecocardiografie", specialty: "cardiologie", durationMin: 30, priceCents: 35000 },
  { key: "cardio_stress", physician: "owner", name: "Test de efort EKG", specialty: "cardiologie", durationMin: 60, priceCents: 40000 },
  { key: "cardio_tele", physician: "owner", name: "Teleconsultație cardiologie", specialty: "cardiologie", durationMin: 30, priceCents: 20000, modality: "video" },
  { key: "mf_consult", physician: "doctor", name: "Consultație medicină de familie", specialty: "medicina_familie", durationMin: 20, priceCents: 15000 },
  { key: "mf_chronic", physician: "doctor", name: "Control boli cronice", specialty: "medicina_familie", durationMin: 20, priceCents: 10000 },
  { key: "mf_vaccine", physician: "doctor", name: "Vaccinare și bilanț", specialty: "medicina_familie", durationMin: 20, priceCents: 8000 },
];

export const visitType = (key: VisitTypeKey): DemoVisitType => {
  const vt = VISIT_TYPES.find((v) => v.key === key);
  if (!vt) throw new Error(`unknown visit type ${key}`);
  return vt;
};

export type AppointmentStatus = "booked" | "confirmed" | "completed" | "no_show" | "cancelled";
export type AppointmentChannel = "whatsapp" | "phone_ai" | "staff" | "portal" | "direct";

/** Who the appointment is for: a documented, an agenda or a scenario patient. */
export type PatientRef =
  | { kind: "profile"; key: string }
  | { kind: "agenda"; index: number }
  | { kind: "scenario"; key: string };

export type BlueprintAppointment = {
  /** Stable handle the seeder maps to the inserted id. */
  ref: string;
  physician: DemoPhysicianKey;
  patient: PatientRef;
  at: DemoAt;
  durationMin: number;
  visitType: VisitTypeKey;
  status: AppointmentStatus;
  channel: AppointmentChannel;
};

export const refKey = (p: PatientRef) => (p.kind === "agenda" ? `a${p.index}` : p.key);

/** Occupancy of one physician on one day + who is booked that day. */
class Ledger {
  private busy = new Map<string, [number, number][]>();
  private patientDays = new Set<string>();
  private patientCount = new Map<string, number>();
  private patientDayList = new Map<string, number[]>();
  readonly appointments: BlueprintAppointment[] = [];

  free(physician: DemoPhysicianKey, day: number, start: number, duration: number): boolean {
    const list = this.busy.get(`${physician}|${day}`) ?? [];
    return list.every(([s, e]) => start + duration <= s || start >= e);
  }

  patientFree(p: PatientRef, day: number): boolean {
    return !this.patientDays.has(`${refKey(p)}|${day}`);
  }

  count(p: PatientRef): number {
    return this.patientCount.get(refKey(p)) ?? 0;
  }

  /** Bookings of the patient on day `from` or later (past visits excluded). */
  countFrom(p: PatientRef, from: number): number {
    return (this.patientDayList.get(refKey(p)) ?? []).filter((d) => d >= from).length;
  }

  add(a: BlueprintAppointment): void {
    const k = `${a.physician}|${a.at.day}`;
    const start = minutesOf(a.at.time);
    // A cancelled slot does not hold the physician (the exclusion constraint
    // ignores cancelled rows) — but it is still that patient's day.
    if (a.status !== "cancelled") {
      this.busy.set(k, [...(this.busy.get(k) ?? []), [start, start + a.durationMin]]);
    }
    this.patientDays.add(`${refKey(a.patient)}|${a.at.day}`);
    this.patientCount.set(refKey(a.patient), this.count(a.patient) + 1);
    this.patientDayList.set(refKey(a.patient), [...(this.patientDayList.get(refKey(a.patient)) ?? []), a.at.day]);
    this.appointments.push(a);
  }

  /** First start ≥ `from` on the physician's grid that is free; null if none. */
  firstFree(physician: DemoPhysicianKey, day: number, from: number, duration: number): number | null {
    const step = GRID_MIN[physician];
    const first = minutesOf(WORK_START);
    for (let m = first; m + duration <= minutesOf(WORK_END); m += step) {
      if (m >= from && this.free(physician, day, m, duration)) return m;
    }
    return null;
  }
}

export type CalendarInput = {
  todayDate: string;
  /** Wall-clock minute of "now" in Bucharest. */
  nowMinute: number;
  rng: Prng;
  /** Past confirmed consultations of the documented patients. */
  pastVisits: { ref: string; physician: DemoPhysicianKey; patientKey: string; at: DemoAt; visitType: VisitTypeKey }[];
  /** The scribe patients (and f01): an appointment TODAY, later than now if possible. */
  scribe: { patientKey: string; physician: DemoPhysicianKey; visitType: VisitTypeKey }[];
  /** Fixed appointments on the previous working day (draft_ready visits). */
  previousDay: { ref: string; patientKey: string; physician: DemoPhysicianKey; visitType: VisitTypeKey; from: string }[];
  /** Fixed future appointments: earliest working day ≥ minDay. */
  upcoming: { ref: string; patientKey: string; physician: DemoPhysicianKey; visitType: VisitTypeKey; minDay: number; from: string; status: AppointmentStatus }[];
  /** Documented patients who may get one routine future appointment. */
  documented: { patientKey: string; physician: DemoPhysicianKey; visitType: VisitTypeKey }[];
  /** Who fills the rest of each physician's calendar. */
  fill: Record<DemoPhysicianKey, PatientRef[]>;
  /** Scenario patients (#19): appointments ahead, earliest working day ≥ minDay. */
  scenarioUpcoming: { patient: PatientRef; physician: DemoPhysicianKey; visitType: VisitTypeKey; channel: AppointmentChannel; minDay: number; from: string }[];
  /** The Teleconsultație of the day (#257): today, in the slot whose call is open now. */
  teleconsultNow: { patientKey: string; physician: DemoPhysicianKey; visitType: VisitTypeKey } | null;
  /** «Pacient sosit»: today, on the latest free slot that has started by now. */
  direct: { patient: PatientRef; physician: DemoPhysicianKey; visitType: VisitTypeKey } | null;
};

export type CalendarOutput = {
  appointments: BlueprintAppointment[];
  /** Day offset of the previous working day (negative). */
  previousWorkday: number;
};

const CHANNELS: [AppointmentChannel, number][] = [
  ["staff", 35],
  ["phone_ai", 50],
  ["portal", 15],
];

export function buildCalendar(input: CalendarInput): CalendarOutput {
  const { rng, todayDate, nowMinute } = input;
  const ledger = new Ledger();
  const dateOf = (day: number) => addDays(todayDate, day);

  let previousWorkday = -1;
  while (!isWorkday(dateOf(previousWorkday))) previousWorkday--;

  const statusFor = (day: number, start: number, duration: number): AppointmentStatus => {
    if (day < 0) return rng.weighted([["completed", 85], ["no_show", 8], ["cancelled", 7]] as const);
    if (day === 0 && start + duration <= nowMinute) return "completed";
    if (day === 0 && start < nowMinute) return "confirmed"; // in progress
    if (day === 0) return rng.weighted([["confirmed", 65], ["booked", 35]] as const);
    if (day === 1) return rng.weighted([["confirmed", 45], ["booked", 55]] as const);
    return rng.weighted([["booked", 80], ["confirmed", 12], ["cancelled", 8]] as const);
  };

  // 1. Past consultations: completed, at the authored time, nudged along the
  //    grid only if two stories happen to share a slot.
  for (const v of input.pastVisits) {
    const duration = visitType(v.visitType).durationMin;
    let start = minutesOf(v.at.time);
    while (!ledger.free(v.physician, v.at.day, start, duration)) start += GRID_MIN[v.physician];
    ledger.add({
      ref: v.ref,
      physician: v.physician,
      patient: { kind: "profile", key: v.patientKey },
      at: { day: v.at.day, time: timeOf(start) },
      durationMin: duration,
      visitType: v.visitType,
      status: "completed",
      channel: "staff",
    });
  }

  // 1b. The Teleconsultație of the day: in the slot whose call is open now,
  //     else the nearest one of the video hours (before them: the first;
  //     after them: the last, its call closed). Azi keeps it open later in
  //     the day (src/lib/demo/teleconsult.ts).
  if (input.teleconsultNow) {
    const t = input.teleconsultNow;
    const duration = visitType(t.visitType).durationMin;
    const step = GRID_MIN[t.physician];
    const target = demoTeleconsultSlot(nowMinute, duration) ?? (nowMinute < minutesOf(VIDEO_START) ? minutesOf(VIDEO_START) : lastVideoStart(duration));
    const tries = [0, -1, 1, -2, 2, 3, 4, 5, 6].map((k) => target + k * step);
    const start = tries.find((m) => m >= minutesOf(VIDEO_START) && m <= lastVideoStart(duration) && ledger.free(t.physician, 0, m, duration));
    if (start !== undefined && ledger.patientFree({ kind: "profile", key: t.patientKey }, 0)) {
      ledger.add({
        ref: `tele:${t.patientKey}`,
        physician: t.physician,
        patient: { kind: "profile", key: t.patientKey },
        at: { day: 0, time: timeOf(start) },
        durationMin: duration,
        visitType: t.visitType,
        status: "confirmed",
        channel: "portal",
      });
    }
  }

  // 2. The scribe patients, today, after now (two per physician, one free
  //    slot apart so the presenter has room). After hours: the day's last
  //    slots, confirmed — never `booked` in the past.
  const lastStart = (physician: DemoPhysicianKey, duration: number) =>
    minutesOf(WORK_END) - duration - ((minutesOf(WORK_END) - duration - minutesOf(WORK_START)) % GRID_MIN[physician]);
  for (const physician of ["owner", "doctor"] as const) {
    const mine = input.scribe.filter((s) => s.physician === physician);
    const step = GRID_MIN[physician];
    let from = Math.max(minutesOf(WORK_START), Math.ceil((nowMinute + 15) / step) * step);
    for (let i = 0; i < mine.length; i++) {
      const s = mine[i];
      const duration = visitType(s.visitType).durationMin;
      let start = ledger.firstFree(physician, 0, from, duration);
      if (start === null) {
        // Too late today: fill backwards from the last slot of the day.
        start = lastStart(physician, duration) - (mine.length - 1 - i) * 2 * step;
        while (!ledger.free(physician, 0, start, duration)) start -= step;
      }
      ledger.add({
        ref: `scribe:${s.patientKey}`,
        physician,
        patient: { kind: "profile", key: s.patientKey },
        at: { day: 0, time: timeOf(start) },
        durationMin: duration,
        visitType: s.visitType,
        status: "confirmed",
        channel: "phone_ai",
      });
      from = start + 2 * step;
    }
  }

  // 3. Fixed appointments: the draft_ready visits yesterday, then upcoming.
  for (const f of input.previousDay) {
    const duration = visitType(f.visitType).durationMin;
    const start = ledger.firstFree(f.physician, previousWorkday, minutesOf(f.from), duration) ?? minutesOf(f.from);
    ledger.add({
      ref: f.ref,
      physician: f.physician,
      patient: { kind: "profile", key: f.patientKey },
      at: { day: previousWorkday, time: timeOf(start) },
      durationMin: duration,
      visitType: f.visitType,
      status: "completed",
      channel: "staff",
    });
  }
  for (const f of input.upcoming) {
    const duration = visitType(f.visitType).durationMin;
    for (let day = f.minDay; day <= LAST_DAY; day++) {
      if (!isWorkday(dateOf(day))) continue;
      const from = day === 0 ? Math.max(minutesOf(f.from), nowMinute + 30) : minutesOf(f.from);
      const start = ledger.firstFree(f.physician, day, from, duration);
      if (start === null || !ledger.patientFree({ kind: "profile", key: f.patientKey }, day)) continue;
      ledger.add({
        ref: f.ref,
        physician: f.physician,
        patient: { kind: "profile", key: f.patientKey },
        at: { day, time: timeOf(start) },
        durationMin: duration,
        visitType: f.visitType,
        status: f.status,
        channel: rng.weighted(CHANNELS),
      });
      break;
    }
  }

  // 3b. Today's Pacient sosit (channel 'direct'), then the scenario patients'
  //     appointments.
  if (input.direct) {
    const { patient, physician } = input.direct;
    const duration = visitType(input.direct.visitType).durationMin;
    const step = GRID_MIN[physician];
    let start: number | null = null;
    for (let m = lastStart(physician, duration); m >= minutesOf(WORK_START); m -= step) {
      if (m <= nowMinute && ledger.free(physician, 0, m, duration)) {
        start = m;
        break;
      }
    }
    // Before opening, or nothing free since: the first free slot of the day.
    start ??= ledger.firstFree(physician, 0, minutesOf(WORK_START), duration);
    if (start !== null) {
      ledger.add({
        ref: `direct:${refKey(patient)}`,
        physician,
        patient,
        at: { day: 0, time: timeOf(start) },
        durationMin: duration,
        visitType: input.direct.visitType,
        status: "confirmed",
        channel: "direct",
      });
    }
  }
  for (const s of input.scenarioUpcoming) {
    const duration = visitType(s.visitType).durationMin;
    for (let day = s.minDay; day <= LAST_DAY; day++) {
      if (!isWorkday(dateOf(day))) continue;
      const start = ledger.firstFree(s.physician, day, minutesOf(s.from), duration);
      if (start === null || !ledger.patientFree(s.patient, day)) continue;
      ledger.add({
        ref: `scenario:${refKey(s.patient)}`,
        physician: s.physician,
        patient: s.patient,
        at: { day, time: timeOf(start) },
        durationMin: duration,
        visitType: s.visitType,
        status: day === 1 ? "confirmed" : "booked",
        channel: s.channel,
      });
      break;
    }
  }

  // 4. Routine controls: about half of the other documented patients have one
  //    future appointment in the window.
  for (const d of input.documented) {
    if (rng.next() < 0.5) continue;
    const day = 1 + rng.int(9);
    if (!isWorkday(dateOf(day))) continue;
    const p: PatientRef = { kind: "profile", key: d.patientKey };
    if (!ledger.patientFree(p, day)) continue;
    const duration = visitType(d.visitType).durationMin;
    const start = ledger.firstFree(d.physician, day, minutesOf(WORK_START) + rng.int(12) * GRID_MIN[d.physician], duration);
    if (start === null) continue;
    ledger.add({
      ref: `control:${d.patientKey}`,
      physician: d.physician,
      patient: p,
      at: { day, time: timeOf(start) },
      durationMin: duration,
      visitType: d.visitType,
      status: statusFor(day, start, duration),
      channel: rng.weighted(CHANNELS),
    });
  }

  // 5. Fill each working day to ~FILL with the cabinet's patients (at most
  //    AGENDA_MAX_VISITS each in the window, never two on one day). The pool
  //    is small, so its bookings are spread evenly over the days rather than
  //    used up by the first ones.
  const days = [previousWorkday, ...Array.from({ length: 10 }, (_, i) => i)].filter((d) => isWorkday(dateOf(d)));
  const AGENDA_TYPES: Record<DemoPhysicianKey, [VisitTypeKey, number][]> = {
    owner: [["cardio_consult", 50], ["cardio_control", 35], ["cardio_echo", 15]],
    doctor: [["mf_consult", 55], ["mf_chronic", 35], ["mf_vaccine", 10]],
  };
  for (const physician of ["owner", "doctor"] as const) {
    const step = GRID_MIN[physician];
    const grid: number[] = [];
    for (let m = minutesOf(WORK_START); m + step <= minutesOf(WORK_END); m += step) grid.push(m);
    const pool = rng.shuffle(input.fill[physician]);
    let cursor = 0;
    let left = pool.reduce((n, p) => n + Math.max(0, AGENDA_MAX_VISITS - ledger.countFrom(p, previousWorkday)), 0);
    for (const [d, day] of days.entries()) {
      const held = grid.filter((m) => !ledger.free(physician, day, m, step)).length;
      const share = Math.ceil(left / (days.length - d));
      const target = Math.min(Math.round(FILL * grid.length), held + share);
      const open = rng.shuffle(grid.filter((m) => ledger.free(physician, day, m, step)));
      for (let n = held, i = 0; n < target && i < open.length; i++) {
        const start = open[i];
        const vt = rng.weighted(AGENDA_TYPES[physician]);
        const duration = visitType(vt).durationMin;
        if (!ledger.free(physician, day, start, duration)) continue;
        // Next agenda patient free that day with fewer than two bookings.
        let patient: PatientRef | null = null;
        for (let tries = 0; tries < pool.length; tries++) {
          const candidate = pool[(cursor + tries) % pool.length];
          if (ledger.patientFree(candidate, day) && ledger.countFrom(candidate, previousWorkday) < AGENDA_MAX_VISITS) {
            patient = candidate;
            cursor = (cursor + tries + 1) % pool.length;
            break;
          }
        }
        if (!patient) break;
        ledger.add({
          ref: `fill:${physician}:${day}:${timeOf(start)}`,
          physician,
          patient,
          at: { day, time: timeOf(start) },
          durationMin: duration,
          visitType: vt,
          status: statusFor(day, start, duration),
          channel: rng.weighted(CHANNELS),
        });
        n++;
        left--;
      }
    }
  }

  return { appointments: ledger.appointments, previousWorkday };
}

/**
 * Mon–Fri working hours for both physicians. Dr. Ana Pop also sees patients
 * by video (#257): in the cabinet's hours, then video only until VIDEO_END.
 */
export function availability(): {
  physician: DemoPhysicianKey;
  weekday: number;
  start: string;
  end: string;
  modality: "office" | "video" | "both";
}[] {
  return [1, 2, 3, 4, 5].flatMap((wd) => [
    { physician: "owner" as const, weekday: wd, start: WORK_START, end: WORK_END, modality: "both" as const },
    { physician: "owner" as const, weekday: wd, start: WORK_END, end: VIDEO_END, modality: "video" as const },
    { physician: "doctor" as const, weekday: wd, start: WORK_START, end: WORK_END, modality: "office" as const },
  ]);
}

/** Dr. Ana Pop's video hours: the cabinet's, then video only until 19:00. */
export const VIDEO_START = WORK_START;
export const VIDEO_END = "19:00";

/** JOIN_OPENS_MINUTES and JOIN_CLOSES_AFTER_MINUTES of call-window.ts: the blueprint stays free of feature imports. */
const JOIN_OPENS = 10;
const JOIN_CLOSES = 30;
const VIDEO_STEP = GRID_MIN.owner;

const lastVideoStart = (duration: number) => minutesOf(VIDEO_END) - duration;

/**
 * Every start in the video hours whose call is open at `nowMinute`, best
 * first: the grid slot, the one before it, then any 5-minute start (a busy
 * cabinet hour leaves gaps off the grid, 15:50 after a 20-minute visit).
 */
export function demoTeleconsultStarts(nowMinute: number, duration: number): number[] {
  const open = (m: number) =>
    m >= minutesOf(VIDEO_START) && m <= lastVideoStart(duration) && m - JOIN_OPENS <= nowMinute && nowMinute < m + duration + JOIN_CLOSES;
  const grid = demoTeleconsultSlot(nowMinute, duration);
  const out = grid === null ? [] : [grid, grid - VIDEO_STEP];
  for (let m = Math.floor((nowMinute + JOIN_OPENS) / 5) * 5; m > nowMinute - duration - JOIN_CLOSES; m -= 5) out.push(m);
  return [...new Set(out)].filter(open);
}

/**
 * The start, on the 30-minute grid of the video hours, of a Teleconsultație
 * whose call is open at `nowMinute` (it opens 10 minutes before the start);
 * null outside the video hours.
 */
export function demoTeleconsultSlot(nowMinute: number, duration: number): number | null {
  const start = Math.floor((nowMinute + JOIN_OPENS) / VIDEO_STEP) * VIDEO_STEP;
  if (start < minutesOf(VIDEO_START)) return null;
  const last = lastVideoStart(duration);
  if (start <= last) return start;
  // After the last start: the last slot, while its call is still open.
  return nowMinute < last + duration + JOIN_CLOSES ? last : null;
}

