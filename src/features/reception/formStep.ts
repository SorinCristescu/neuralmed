// The pre-consultation form step, spoken after a NEW patient's phone booking.
//
// Every new patient owes a form before the first visit. The email asked at
// the booking (ticket #76) is where the link goes, no question asked.
// Without one, the receptionist asks for an e-mail address (written only onto
// a Fișă this booking created; ticket #76); without that either, the form is
// filled in at the cabinet and the patient comes 15 minutes early. There is
// no WhatsApp (ADR-0002). Code opens the step (so it cannot be
// skipped) and decides plain da/nu answers to ITS OWN questions; a dictated
// address or anything vaguer goes to the model, which ends the step with the
// set_form_delivery tool.

import type { ReconfirmIntent } from "@/features/reception/server/reconfirm";

/** What the cabinet can actually send the link on. */
export type FormChannels = { email: boolean };

export type FormChoice =
  | { channel: "email"; email: string }
  | { channel: "in_office" };

export const ANYTHING_ELSE_RO = "Vă mai pot ajuta cu ceva?";

// Neutral wording: a parent booking for a child hears it too.
const FORM_INTRO_RO =
  "Fiind prima consultație la noi, avem un formular de pre-consultație care trebuie completat înainte de vizită.";
export const FORM_ASK_EMAIL_RO = "Vi-l putem trimite pe email. Îmi spuneți adresa de email?";
const FORM_EARLY_RO = "De aceea vă rog să veniți cu 15 minute înainte de ora programării.";

/** The closing line once the patient has chosen, ending on the usual question. */
export function formChoiceLine(choice: FormChoice): string {
  switch (choice.channel) {
    case "email":
      return `Vă trimitem linkul către formular pe email. Vă rog să-l completați înainte de consultație. ${ANYTHING_ELSE_RO}`;
    case "in_office":
      return `Nu este nicio problemă: formularul se completează la cabinet, înainte de consultație. ${FORM_EARLY_RO} ${ANYTHING_ELSE_RO}`;
  }
}

/**
 * The line that opens the step, said right after the booking. An email the
 * caller already gave at the booking (ticket #76) is where the link goes, no
 * question asked (resolved: email). A cabinet that does not send forms by
 * e-mail skips the question: the patient is told at once to come early
 * (resolved: in_office).
 */
export function formStepOpening(
  ch: FormChannels,
  opts: { emailOnFile?: boolean } = {},
): { line: string; resolved?: "in_office" | "email" } {
  if (ch.email && opts.emailOnFile) {
    return {
      line: `${FORM_INTRO_RO} Vă trimitem linkul către formular pe email. Vă rog să-l completați înainte de consultație. ${ANYTHING_ELSE_RO}`,
      resolved: "email",
    };
  }
  if (ch.email) return { line: `${FORM_INTRO_RO} ${FORM_ASK_EMAIL_RO}` };
  return {
    line: `Fiind prima consultație la noi, formularul de pre-consultație se completează la cabinet, înainte de consultație. ${FORM_EARLY_RO} ${ANYTHING_ELSE_RO}`,
    resolved: "in_office",
  };
}

export type FormReplyDecision = { resolve: FormChoice; detail: string } | null;

/**
 * A plain "nu" to the step's own question, decided in code. Anything else —
 * a dictated address, a bare "da", a cut-off question — returns null and the
 * model handles it. Keyed on the LAST agent line, not on stored state, so
 * a question the model rephrased is never answered by these rules.
 */
export function decideFormReply(
  lastAgentLine: string,
  intent: ReconfirmIntent,
  ch: FormChannels,
): FormReplyDecision {
  const last = lastAgentLine.trim();
  if (ch.email && last.endsWith(FORM_ASK_EMAIL_RO) && intent === "decline") {
    return { resolve: { channel: "in_office" }, detail: "in_office" };
  }
  return null;
}

/** System-prompt block while the step is open (voice). */
export function formStepBlock(ch: FormChannels): string {
  const email = ch.email
    ? `- Cere-i adresa de email (o singură dată). Scrie adresa corect din ce dictează („ion punct pop a rond gmail punct com” → ion.pop@gmail.com), citește-o înapoi o dată și, după „da”, apelează set_form_delivery cu channel "email" și email.\n- Dacă nu are email sau nu vrea să-l dea, apelează set_form_delivery cu channel "in_office".`
    : `- Apelează set_form_delivery cu channel "in_office" (cabinetul nu trimite pe email).`;
  return `ETAPA FORMULARULUI DE PRE-CONSULTAȚIE (pacient nou, OBLIGATORIE, în curs):
Programarea e făcută. Pacientul trebuie să afle cum primește formularul de pre-consultație.
${email}
- După set_form_delivery spune EXACT fraza din câmpul "say" al rezultatului.
- Nu încheia apelul și nu trece la alt subiect înainte de set_form_delivery. Dacă pacientul întreabă altceva, răspunde scurt, apoi revino la întrebarea despre formular.`;
}
