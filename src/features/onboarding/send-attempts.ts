// How many times the first message of a form invitation is attempted, and
// what Recepția reads when it did not go out (#74, migration 0116).
//
// Pure, no DB, no server-only: the sender (server/dispatch.ts), the job
// (inngest/send-invitations.ts) and the Fișă (PatientFormsCard) share it.

/** Why the first message did not go out, as kept on the invitation. */
export type SendError = "no_channel" | "no_token" | "not_sent";

/**
 * After this many failed attempts the invitation is marked failed and the job
 * no longer retries it. Recepția can still resend it by hand.
 */
export const MAX_SEND_ATTEMPTS = 3;

/** The reason, as a sentence for the Fișă. */
export const SEND_ERROR_TEXT: Record<SendError, string> = {
  no_channel: "nu avem pe ce trimite: niciun canal pornit în setările cabinetului nu are o adresă a pacientului.",
  no_token: "linkul nu a putut fi emis.",
  not_sent: "emailul sau mesajul nu a fost livrat.",
};
