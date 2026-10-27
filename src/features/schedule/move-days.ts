import { hoursRo } from "@/features/reception/selfService";
import { formatAppTime } from "@/lib/datetime";

// What the «Mut» picker and the Programare's page say, shared by the page in
// the e-mail (#71, #72) and the patient portal (#86).

export type MoveDay = {
  /** The Cabinet's calendar day, yyyy-MM-dd. */
  id: string;
  /** «lun., 26 oct.», on the day chip. */
  label: string;
  /** «luni, 26 octombrie», in the question. */
  longLabel: string;
  times: { startsAt: string; label: string }[];
};

/** The free hours, by the Cabinet's calendar day, as the picker shows them. */
export function byDay(slots: { startsAt: Date }[]): MoveDay[] {
  const days: MoveDay[] = [];
  for (const s of slots) {
    const id = formatAppTime(s.startsAt, "yyyy-MM-dd");
    let day = days.at(-1);
    if (day?.id !== id) {
      day = { id, label: formatAppTime(s.startsAt, "EEE, d MMM"), longLabel: formatAppTime(s.startsAt, "EEEE, d MMMM"), times: [] };
      days.push(day);
    }
    day.times.push({ startsAt: s.startsAt.toISOString(), label: formatAppTime(s.startsAt, "HH:mm") });
  }
  return days;
}

/** "Sunați la cabinet, la …": said whenever the patient cannot do it alone. */
export function callLineFor(phone: string | null): string {
  return phone ? `Sunați la cabinet, la ${phone}.` : "Vă rugăm să sunați la cabinet.";
}

/** Until when the patient moves or cancels alone, and the Cabinet's phone for the rest. */
export function deadlineLine(canChange: boolean, cancelHours: number, phone: string | null, where = "din acest link"): string {
  const call = phone ? `sunați la cabinet, la ${phone}` : "vă rugăm să sunați la cabinet";
  if (!canChange) {
    return `Mutarea sau anularea ${where} se poate face cu cel puțin ${hoursRo(cancelHours)} înainte de programare. Acum, pentru mutare sau anulare, ${call}.`;
  }
  const until = cancelHours === 0 ? "până la ora programării" : `până cu ${hoursRo(cancelHours)} înainte de programare`;
  return `Puteți muta sau anula ${where === "din acest link" ? "de aici" : where} ${until}. Pentru orice întrebare, ${call}.`;
}
