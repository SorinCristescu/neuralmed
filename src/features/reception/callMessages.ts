// What the phone receptionist does with requests it cannot solve itself:
// a late arrival, a complaint, results, a prescription, documents. Each is a
// task for the cabinet; the line the caller hears depends on the kind, so a
// late patient is not told "you will be called back" for nothing.

export const MESSAGE_KINDS = ["intarziere", "reclamatie", "rezultate", "reteta", "documente", "altele"] as const;
export type MessageKind = (typeof MESSAGE_KINDS)[number];

/** Shown in the task title: «Mesaj (rețetă) de la recepția telefonică…». */
export const MESSAGE_TOPIC_RO: Partial<Record<MessageKind, string>> = {
  rezultate: "rezultate",
  reteta: "rețetă",
  documente: "documente",
};

// Late arrivals up to this many minutes are only announced; beyond it the
// cabinet decides (and calls back) whether the doctor can still see them —
// practices.settings.lateToleranceMinutes, set in Organizație › Recepție.
export const LATE_DEFAULT_MINUTES = 15;
export const LATE_MINUTE_OPTIONS = [5, 10, 15, 20, 30, 45] as const;

export function lateToleranceMinutes(settings: unknown): number {
  const raw = (settings as { lateToleranceMinutes?: unknown } | null)?.lateToleranceMinutes;
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : LATE_DEFAULT_MINUTES;
  return Math.min(Math.max(n, 1), 120);
}

export function minutesRo(n: number): string {
  if (n === 1) return "un minut";
  return `${n} ${n < 20 ? "minute" : "de minute"}`;
}

const ANYTHING_ELSE = "Vă mai pot ajuta cu ceva?";

export function lateLine(minutes: number, tolerance: number): { say: string; overTolerance: boolean } {
  const announced = `Am anunțat cabinetul că întârziați ${minutesRo(minutes)}.`;
  if (minutes <= tolerance) return { say: `${announced} ${ANYTHING_ELSE}`, overTolerance: false };
  return {
    say: `${announced} Fiind o întârziere mai mare, un coleg vă va suna în scurt timp să vă spună dacă medicul vă mai poate primi azi sau mutăm programarea. ${ANYTHING_ELSE}`,
    overTolerance: true,
  };
}

export const COMPLAINT_LINE =
  `Am notat sesizarea dumneavoastră și am transmis-o cabinetului. O persoană responsabilă vă va contacta. ${ANYTHING_ELSE}`;

export const MESSAGE_LINE = `Am transmis mesajul cabinetului și veți fi sunat înapoi. ${ANYTHING_ELSE}`;
