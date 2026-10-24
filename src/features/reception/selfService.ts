// How close to an appointment a patient may still move or cancel it ON THEIR
// OWN: through the assistant (phone or WhatsApp) and from the Programare's
// page in the e-mail (ticket #71, schedule/server/action-link.ts) —
// practices.settings.minHoursBefore, set in Organizație › Recepție. Inside the
// window the change goes to a person.
// The rule looks at the EXISTING appointment, never at the new date asked for.

export const SELF_SERVICE_DEFAULT_HOURS = 24;
export const SELF_SERVICE_MAX_HOURS = 168;

/** Choices offered in Recepție (0 = any time before the appointment). */
export const SELF_SERVICE_HOUR_OPTIONS = [0, 2, 4, 12, 24, 48, 72] as const;

export function selfServiceHours(settings: unknown): number {
  const raw = (settings as { minHoursBefore?: unknown } | null)?.minHoursBefore;
  const n = typeof raw === "number" && Number.isFinite(raw) ? Math.round(raw) : SELF_SERVICE_DEFAULT_HOURS;
  return Math.min(Math.max(n, 0), SELF_SERVICE_MAX_HOURS);
}

export function hoursRo(n: number): string {
  return `${n} ${n === 1 ? "oră" : n < 20 ? "ore" : "de ore"}`;
}

/**
 * The refusal the model receives when the appointment is too close. It must
 * tell the caller WHY (the existing appointment is too close — another date
 * changes nothing) and offer a person, instead of retrying other dates.
 */
export function tooCloseMessage(minHours: number, channel: "whatsapp" | "phone_ai"): string {
  const rule =
    `Programarea pacientului este peste mai puțin de ${hoursRo(minHours)}. Cabinetul permite ` +
    `mutarea sau anularea prin asistent doar cu cel puțin ${hoursRo(minHours)} înainte de ora ` +
    `programării existente — noua dată propusă nu schimbă nimic, deci NU mai propune alte date și ` +
    `NU mai încerca această modificare. Explică-i pacientului asta într-o frază.`;
  return channel === "phone_ai"
    ? `${rule} Apoi oferă: în program, legătura cu un coleg (transfer_to_human); altfel un mesaj pentru cabinet (take_message).`
    : `${rule} Apoi apelează handoff, ca un coleg de la recepție să preia cererea.`;
}
