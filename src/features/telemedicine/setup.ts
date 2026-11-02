// Organizație › Telemedicină (docs/plans/telemedicina.md, #251): the list of
// steps a cabinet walks through (Q-A2) and when patients start seeing
// «Video». Pure and client-safe; the server fills SetupInput.

export type SetupDoctor = {
  /** physicianEligibility(...).ok: a physician with an allowed HG 1133 specialty. */
  eligible: boolean;
  /** The admin picked them for Teleconsultații. */
  picked: boolean;
  testPassed: boolean;
  /** At least one interval of their schedule is Video or Ambele. */
  hasVideoHours: boolean;
};

export type SetupInput = {
  enabled: boolean;
  doctors: SetupDoctor[];
  /** Active visit types with modality «video». */
  videoTypeCount: number;
  /** The admin confirmed the contact and technical-support texts (Q-A8). */
  textsConfirmed: boolean;
};

export type StepKey = "pornire" | "specialitati" | "medici" | "tipuri" | "program" | "texte" | "apel_test" | "plata";

/** done · todo · blocked (waits for another ticket) · later (Faza B). */
export type StepStatus = "done" | "todo" | "blocked" | "later";

export type SetupStep = { key: StepKey; status: StepStatus };

const done = (ok: boolean): StepStatus => (ok ? "done" : "todo");

export function setupSteps(input: SetupInput, opts: { testCallAvailable: boolean }): SetupStep[] {
  const eligible = input.doctors.filter((d) => d.eligible);
  const picked = eligible.filter((d) => d.picked);
  return [
    { key: "pornire", status: done(input.enabled) },
    { key: "specialitati", status: done(eligible.length > 0) },
    { key: "medici", status: done(picked.length > 0) },
    { key: "tipuri", status: done(input.videoTypeCount > 0) },
    { key: "program", status: done(picked.some((d) => d.hasVideoHours)) },
    { key: "texte", status: done(input.textsConfirmed) },
    {
      key: "apel_test",
      status: opts.testCallAvailable ? done(picked.some((d) => d.testPassed)) : "blocked",
    },
    { key: "plata", status: "later" },
  ];
}

/** Progress over Faza A: every step except the payment one. */
export function setupProgress(steps: SetupStep[]): { done: number; total: number } {
  const counted = steps.filter((s) => s.status !== "later");
  return { done: counted.filter((s) => s.status === "done").length, total: counted.length };
}

/** Patients see «Video» for this cabinet: its part is done and one doctor is fully ready. */
export function visibleInPortal(input: SetupInput): boolean {
  return (
    input.enabled &&
    input.videoTypeCount > 0 &&
    input.textsConfirmed &&
    input.doctors.some((d) => d.eligible && d.picked && d.testPassed && d.hasVideoHours)
  );
}

export type TelemedicineTexts = {
  /** How the patient reaches the cabinet about a Teleconsultație. */
  contact: string;
  /** Who helps when the call does not work. */
  support: string;
  confirmedAt: string | null; // ISO
};

/** practices.settings.telemedicine, read defensively. */
export function parseTelemedicineTexts(settings: unknown): TelemedicineTexts {
  const empty: TelemedicineTexts = { contact: "", support: "", confirmedAt: null };
  if (!settings || typeof settings !== "object") return empty;
  const raw = (settings as Record<string, unknown>).telemedicine;
  if (!raw || typeof raw !== "object") return empty;
  const t = raw as Record<string, unknown>;
  if (typeof t.contact !== "string" || typeof t.support !== "string") return empty;
  return {
    contact: t.contact,
    support: t.support,
    confirmedAt: typeof t.confirmedAt === "string" ? t.confirmedAt : null,
  };
}
