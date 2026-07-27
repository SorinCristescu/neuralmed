// Romanian mobile carriers, for the conditional-forwarding instructions.
//
// Lives in its own pure module because a "use server" file may export ONLY
// async functions — a plain const there is a runtime error at module
// evaluation, and both the client panel and the server actions need this list.

export const CARRIERS = ["orange", "vodafone", "digi", "telekom"] as const;

export type Carrier = (typeof CARRIERS)[number];

export const CARRIER_LABELS: Record<Carrier, string> = {
  orange: "Orange",
  vodafone: "Vodafone",
  digi: "Digi",
  telekom: "Telekom",
};
