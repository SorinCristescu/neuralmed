// The first step of sign-up (ticket #85): who the account is for. A link may
// already say it (`?ca=pacient` from the portal, `?ca=cabinet`), and an
// invitation into a cabinet (`__clerk_ticket`) never asks: the invited
// person joins that cabinet.

export type AccountKind = "patient" | "cabinet";

export type SignUpStart =
  | { step: "ticket"; ticket: string }
  | { step: "email"; kind: AccountKind }
  | { step: "choose" };

export function signUpStart(params: { __clerk_ticket?: string | string[]; ca?: string | string[] }): SignUpStart {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
  const ticket = one(params.__clerk_ticket);
  if (ticket) return { step: "ticket", ticket };
  const ca = one(params.ca);
  if (ca === "pacient") return { step: "email", kind: "patient" };
  if (ca === "cabinet") return { step: "email", kind: "cabinet" };
  return { step: "choose" };
}

/** Where the new account lands once signed up. */
export const HOME_OF: Record<AccountKind, string> = { patient: "/portal", cabinet: "/dashboard" };
