// The e-mail the demo sends for real: e-mail to a Pacient, through the one
// patient sender (patient-email.ts) — the forms invitation
// (docs/plans/formulare-pacient-e2e.md, Pas 7) and the Programare's
// confirmation, move, cancellation and memento (ticket #115) — so a prospect
// testing the demo sees the whole flow land in their own inbox. Everything
// else stays simulated.
//
// No fixed list of addresses (the user's call). Three guards instead:
//   1. seed and non-routable addresses never receive anything;
//   2. every message says it is a demo, in the subject and the footer;
//   3. at most DEMO_MAIL_DAILY_CAP per demo cabinet per day, so the demo can
//      not be used to send mail in our name (the patient sender counts the
//      day's «sent» rows in the jurnalul emailurilor; the forms invitation
//      also defers on its own count, dispatch.ts).

export const DEMO_MAIL_DAILY_CAP = 20;

export const DEMO_MAIL_FOOTER = "Mesaj din cabinetul demo NeuralMed — date fictive.";

// RFC 2606 / 6761 names: reserved for examples and tests, never a real inbox.
const RESERVED_PATTERN = "(^|\\.)(example\\.(com|org|net)|example|test|invalid|localhost)$";
const RESERVED = new RegExp(RESERVED_PATTERN, "i");
/** The same rule for Postgres (`domain !~* …`), so the cap counts what this lets through. */
export const DEMO_RESERVED_DOMAINS_SQL = RESERVED_PATTERN;

export function demoMailAddressAllowed(to: string): boolean {
  const at = to.trim().lastIndexOf("@");
  if (at <= 0) return false;
  const domain = to.trim().slice(at + 1);
  if (!domain || !domain.includes(".")) return false;
  return !RESERVED.test(domain);
}

export function demoSubject(subject: string): string {
  return subject.startsWith("[Demo]") ? subject : `[Demo] ${subject}`;
}
