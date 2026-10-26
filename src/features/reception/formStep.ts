// The pre-consultation form step, spoken after a NEW patient's phone booking.
//
// Every new patient owes a form before the first visit. The email asked at
// the booking (ticket #76) is where the link goes, no question asked.
// Without one, the receptionist asks how to send the link: WhatsApp on the
// calling number, else an e-mail address (only onto a Fișă this booking
// created; ticket #76), else the form is filled in at the cabinet and the
// patient comes 15 minutes early. Code opens the step (so it cannot be
// skipped) and decides plain da/nu answers to ITS OWN questions; a dictated
// address or anything vaguer goes to the model, which ends the step with the
// set_form_delivery tool.

import type { ReconfirmIntent } from "@/features/reception/server/reconfirm";

/** What the cabinet can actually send the link on. */
export type FormChannels = { whatsapp: boolean; email: boolean };

export type FormChoice =
  | { channel: "whatsapp" }
  | { channel: "email"; email: string }
  | { channel: "in_office" };

export const ANYTHING_ELSE_RO = "Vă mai pot ajuta cu ceva?";

// Neutral wording: a parent booking for a child hears it too.
const FORM_INTRO_RO =
  "Fiind prima consultație la noi, avem un formular de pre-consultație care trebuie completat înainte de vizită.";
export const FORM_ASK_WHATSAPP_RO = "Folosiți WhatsApp pe numărul de pe care sunați acum?";
export const FORM_ASK_EMAIL_RO = "Vi-l putem trimite pe email. Îmi spuneți adresa de email?";
export const FORM_ASK_EMAIL_AFTER_NO_RO = "Atunci vi-l putem trimite pe email. Îmi spuneți adresa de email?";
const FORM_EARLY_RO = "De aceea vă rog să veniți cu 15 minute înainte de ora programării.";

/** The closing line once the patient has chosen, ending on the usual question. */
export function formChoiceLine(choice: FormChoice): string {
  switch (choice.channel) {
    case "whatsapp":
      return `Vă trimitem linkul către formular pe WhatsApp. Vă rog să-l completați înainte de consultație. ${ANYTHING_ELSE_RO}`;
    case "email":
      return `Vă trimitem linkul către formular pe email. Vă rog să-l completați înainte de consultație. ${ANYTHING_ELSE_RO}`;
    case "in_office":
      return `Nu este nicio problemă: formularul se completează la cabinet, înainte de consultație. ${FORM_EARLY_RO} ${ANYTHING_ELSE_RO}`;
  }
}

/**
 * The line that opens the step, said right after the booking. An email the
 * caller already gave at the booking (ticket #76) is where the link goes, no
 * question asked (resolved: email). A cabinet that can send on neither
 * channel skips the question: the patient is told at once to come early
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
  if (ch.whatsapp) return { line: `${FORM_INTRO_RO} ${FORM_ASK_WHATSAPP_RO}` };
  if (ch.email) return { line: `${FORM_INTRO_RO} ${FORM_ASK_EMAIL_RO}` };
  return {
    line: `Fiind prima consultație la noi, formularul de pre-consultație se completează la cabinet, înainte de consultație. ${FORM_EARLY_RO} ${ANYTHING_ELSE_RO}`,
    resolved: "in_office",
  };
}

export type FormReplyDecision =
  | { resolve: FormChoice; detail: string }
  | { say: string; detail: string }
  | null;

/**
 * A plain da/nu to the step's own question, decided in code. Anything else —
 * a dictated address, "pe alt număr", a cut-off question — returns null and
 * the model handles it. Keyed on the LAST agent line, not on stored state, so
 * a question the model rephrased is never answered by these rules.
 */
export function decideFormReply(
  lastAgentLine: string,
  intent: ReconfirmIntent,
  ch: FormChannels,
): FormReplyDecision {
  const last = lastAgentLine.trim();
  if (last.endsWith(FORM_ASK_WHATSAPP_RO)) {
    if (intent === "confirm") return { resolve: { channel: "whatsapp" }, detail: "whatsapp" };
    if (intent === "decline") {
      return ch.email
        ? { say: FORM_ASK_EMAIL_AFTER_NO_RO, detail: "ask_email" }
        : { resolve: { channel: "in_office" }, detail: "in_office" };
    }
    return null;
  }
  if (last.endsWith(FORM_ASK_EMAIL_RO) || last.endsWith(FORM_ASK_EMAIL_AFTER_NO_RO)) {
    if (intent === "decline") return { resolve: { channel: "in_office" }, detail: "in_office" };
    return null;
  }
  return null;
}

/** System-prompt block while the step is open (voice). */
export function formStepBlock(ch: FormChannels): string {
  const email = ch.email
    ? `- Dacă NU folosește WhatsApp, cere-i adresa de email (o singură dată). Scrie adresa corect din ce dictează („ion punct pop a rond gmail punct com” → ion.pop@gmail.com), citește-o înapoi o dată și, după „da”, apelează set_form_delivery cu channel "email" și email.\n- Dacă nu are email sau nu vrea să-l dea, apelează set_form_delivery cu channel "in_office".`
    : `- Dacă NU folosește WhatsApp, apelează set_form_delivery cu channel "in_office". Nu cere aici adresa de email.`;
  return `ETAPA FORMULARULUI DE PRE-CONSULTAȚIE (pacient nou, OBLIGATORIE, în curs):
Programarea e făcută. Pacientul trebuie să afle cum primește formularul de pre-consultație.
- Dacă folosește WhatsApp pe numărul de pe care sună, apelează set_form_delivery cu channel "whatsapp".
${email}
- După set_form_delivery spune EXACT fraza din câmpul "say" al rezultatului.
- Nu încheia apelul și nu trece la alt subiect înainte de set_form_delivery. Dacă pacientul întreabă altceva, răspunde scurt, apoi revino la întrebarea despre formular.`;
}
