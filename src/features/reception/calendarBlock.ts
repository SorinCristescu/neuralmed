import { formatAppTime } from "@/lib/datetime";

// The next days, already worked out, for the reception prompt. The model got
// only "now" and did the arithmetic itself: on a live call (2026-10-21,
// a Wednesday) it offered «joi, 23 octombrie» — the 23rd is a Friday — and
// invented a «marți» in between. Weekday and date now come from one row.

const DAYS = 14;
const LABEL = ["azi", "mâine", "poimâine"];

/** Bucharest calendar day of an instant, as yyyy-MM-dd. */
function dayKey(at: Date): string {
  return formatAppTime(at, "yyyy-MM-dd");
}

export function calendarBlock(now: Date = new Date()): string {
  // Noon UTC of the Bucharest day: whole days stay whole across a DST change.
  const [y, m, d] = dayKey(now).split("-").map(Number);
  const rows: string[] = [];
  for (let i = 0; i < DAYS; i++) {
    const at = new Date(Date.UTC(y, m - 1, d + i, 12));
    const label = LABEL[i] ? `${LABEL[i]}: ` : "";
    rows.push(`- ${label}${formatAppTime(at, "EEEE, d MMMM yyyy")} (${dayKey(at)})`);
  }
  return `CALENDAR (folosește DOAR aceste rânduri pentru zile și date; nu calcula singur):
${rows.join("\n")}
Ziua săptămânii și data spuse pacientului vin din același rând. „Joi” fără altă precizare înseamnă prima joi de după azi din listă.`;
}
