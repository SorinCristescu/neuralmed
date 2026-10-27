// The state of an appointment's forms (W9, #106), in one place for the Azi
// list, the calendar card and the appointment dialog. Pure: no server code.

/** The counts readinessForAppointments returns for one appointment. */
export type FormsCounts = { pending: number; inOfficeOnly: number; total: number };

export type ReadinessKind = "ready" | "chaseable" | "in_office" | "none";

/**
 * ⚠️ The ORDER of these checks is the rule, not an implementation detail.
 *
 * `inOfficeOnly` is tested BEFORE the general pending count, because it is the
 * one state chasing the patient cannot fix — a recording consent (Law
 * 46/2003) has to be taken in person. A front desk that phones a patient about
 * it wastes the call and still has the problem when they arrive. Collapsing
 * the two into "3 pending" is exactly the information loss the badge exists
 * to prevent.
 */
export function readinessKind(row: FormsCounts | undefined | null): ReadinessKind {
  if (!row || row.total === 0) return "none";
  if (row.inOfficeOnly > 0) return "in_office";
  if (row.pending > 0) return "chaseable";
  return "ready";
}

type FormLine = { status: string };
const isDone = (f: FormLine) => f.status === "completed" || f.status === "waived";

/**
 * What the dialog's «Formulare» shows (#106):
 *   - nothing assigned: a success line, no code to show;
 *   - everything done: the completed forms with their date, no code;
 *   - otherwise: «Arată codul QR» and the forms still missing.
 */
export function formsSectionState<F extends FormLine>(
  forms: F[],
): { kind: "nothing" } | { kind: "done"; forms: F[] } | { kind: "missing"; forms: F[] } {
  if (forms.length === 0) return { kind: "nothing" };
  if (forms.every(isDone)) return { kind: "done", forms };
  return { kind: "missing", forms: forms.filter((f) => !isDone(f)) };
}
