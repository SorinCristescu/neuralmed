// Follow-up quick-reply vocabulary (TASK-061). The send cron appends these
// two options to the follow-up question; an inbound reply that matches one is
// a STRUCTURED response (no free-text interpretation, no LLM). Anything else
// is free text, classified downstream (TASK-062).

export const QUICK_REPLIES = {
  well: { digit: "1", label: "Mă simt bine" },
  needs_help: { digit: "2", label: "Am nevoie de ajutor" },
} as const;

export type QuickReplyChoice = keyof typeof QUICK_REPLIES;

export type FollowupResponseValue =
  | { choice: QuickReplyChoice }
  | { freeText: string };

// The two-line suffix the cron adds after the question.
export function quickReplyPrompt(): string {
  return (
    `Răspundeți cu:\n` +
    `1 — ${QUICK_REPLIES.well.label}\n` +
    `2 — ${QUICK_REPLIES.needs_help.label}`
  );
}

// Map an inbound body to a structured choice, or null (→ free text). Matches
// the digit, the exact label, or a clear keyword — case/space-insensitive.
export function parseQuickReply(body: string): QuickReplyChoice | null {
  const norm = body.trim().toLowerCase();
  if (norm === "1" || norm === QUICK_REPLIES.well.label.toLowerCase()) {
    return "well";
  }
  if (norm === "2" || norm === QUICK_REPLIES.needs_help.label.toLowerCase()) {
    return "needs_help";
  }
  return null;
}
