import { CronExpressionParser } from "cron-parser";

// Schedules (step 11). Every workflow schedule is read in Europe/Bucharest,
// so "every day at 09:00" stays 09:00 across the clock changes.

export const SCHEDULE_TZ = "Europe/Bucharest";

export const SCHEDULE_PRESETS: { cron: string; label: string }[] = [
  { cron: "0 * * * *", label: "În fiecare oră" },
  { cron: "0 9 * * *", label: "Zilnic la 09:00" },
  { cron: "0 9 * * 1-5", label: "În zilele lucrătoare la 09:00" },
  { cron: "0 8 * * 1", label: "Lunea la 08:00" },
  { cron: "0 9 1 * *", label: "Pe 1 ale lunii la 09:00" },
];

/** Shortest allowed gap between two runs. */
const MIN_GAP_MS = 5 * 60_000;

export function nextRuns(cron: string, after: Date, count: number): Date[] {
  const it = CronExpressionParser.parse(cron, { currentDate: after, tz: SCHEDULE_TZ });
  const out: Date[] = [];
  for (let i = 0; i < count; i++) out.push(it.next().toDate());
  return out;
}

/** null when valid, otherwise a message for the editor. */
export function validateCron(cron: string): string | null {
  const fields = cron.trim().split(/\s+/);
  if (fields.length !== 5) return "Expresia are nevoie de exact 5 câmpuri (minut oră zi lună zi-a-săptămânii).";
  let runs: Date[];
  try {
    runs = nextRuns(cron, new Date("2026-01-05T00:00:00Z"), 12);
  } catch {
    return "Expresie cron invalidă.";
  }
  for (let i = 1; i < runs.length; i++) {
    if (runs[i].getTime() - runs[i - 1].getTime() < MIN_GAP_MS) {
      return "Un workflow poate rula cel mult o dată la 5 minute.";
    }
  }
  return null;
}

export function describeCron(cron: string): string {
  return SCHEDULE_PRESETS.find((p) => p.cron === cron.trim())?.label ?? `Cron: ${cron.trim()}`;
}
