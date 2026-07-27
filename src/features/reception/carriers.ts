// Romanian mobile carriers, for the conditional-forwarding instructions.
//
// Lives in its own pure module because a "use server" file may export ONLY
// async functions — a plain const there is a runtime error at module
// evaluation, and both the client panel and the server actions need this list.

export const CARRIERS = ["orange", "vodafone", "digi", "telekom"] as const;

// Seconds the cabinet's own line rings before an unanswered call forwards to
// the AI (db/migrations/0052). Must stay a multiple of 5: it is substituted
// into the GSM code **61*<nr>**<seconds>#, whose timer field only accepts
// 5-second steps up to 30.
//
// This is the trade-off dial for Invariant #1 — the longer it is, the more
// certain it is that a human had a real chance to answer first.
export const DEFAULT_NO_ANSWER_SECONDS = 10;

export type Carrier = (typeof CARRIERS)[number];

export const CARRIER_LABELS: Record<Carrier, string> = {
  orange: "Orange",
  vodafone: "Vodafone",
  digi: "Digi",
  telekom: "Telekom",
};
