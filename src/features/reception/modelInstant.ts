import { fromAppTime } from "@/lib/datetime";

// A time written by the Recepția AI's model (stage_booking, stage_reschedule,
// check_availability `from`). The model talks to the patient in Romania's time, but
// the UTC offset it writes is a guess: on 26 Oct 2026, the day after Romania
// went back to +02:00, it staged "15:30+03:00" for the 15:30 slot it had just
// offered, which is 14:30 in Bucharest.
//
// So the offset is ignored and the wall clock is Romania's time. A UTC stamp
// ("Z") is kept as that instant, because it is the `startsAt` copied from
// check_availability and was never the model's arithmetic.

const WITH_OFFSET = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)[+-]\d{2}:?\d{2}$/;

export function parseModelInstant(value: string): Date {
  const text = value.trim();
  if (/Z$/i.test(text)) return new Date(text);
  const wall = WITH_OFFSET.exec(text)?.[1] ?? text;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(wall)) return new Date(Number.NaN);
  return fromAppTime(wall);
}
