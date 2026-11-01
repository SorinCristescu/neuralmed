// Suport (docs/plans/suport-cabinete.md, #223): a cabinet admin's sesizări to
// the NeuralMed team. Pure and client-safe: the cabinet's form, the platform
// and the server share the types, labels, limits and checks.

export const SUPPORT_CATEGORIES = ["bug", "improvement", "feature", "question"] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_CATEGORY_LABEL: Record<SupportCategory, string> = {
  bug: "Eroare",
  improvement: "Îmbunătățire",
  feature: "Funcționalitate nouă",
  question: "Întrebare",
};

export const SUPPORT_STATUSES = ["new", "in_progress", "resolved", "closed"] as const;
export type SupportStatus = (typeof SUPPORT_STATUSES)[number];

export const SUPPORT_STATUS_LABEL: Record<SupportStatus, string> = {
  new: "Nouă",
  in_progress: "În lucru",
  resolved: "Rezolvată",
  closed: "Închisă",
};

export type SupportAuthor = "cabinet" | "platform";

export const SUPPORT_SUBJECT_MAX = 120;
export const SUPPORT_BODY_MAX = 5000;
const PAGE_PATH_MAX = 300;

/** Shown wherever a sesizare is written: the team must never receive patient data. */
export const SUPPORT_PHI_NOTE =
  "Nu includeți date ale pacienților (nume, CNP, diagnostice) în sesizare. Descrieți problema și ecranul pe care apare.";

/** The sesizare's number for people: S-0042. */
export function formatTicketNumber(n: number): string {
  return `S-${String(n).padStart(4, "0")}`;
}

/** The in-app screen a sesizare is about: a path only, never another site. */
export function cleanPagePath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const path = raw.trim().split(/[?#]/)[0];
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  return path.slice(0, PAGE_PATH_MAX);
}

/** A reply worth sending: trimmed, not empty, not over the limit. */
export function parseReply(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const body = raw.trim();
  return body.length > 0 && body.length <= SUPPORT_BODY_MAX ? body : null;
}

export type NewTicket = {
  category: SupportCategory;
  subject: string;
  body: string;
  pagePath: string | null;
};

export type NewTicketField = "category" | "subject" | "body";

export type ParsedTicket = { ok: true; value: NewTicket } | { ok: false; field: NewTicketField; message: string };

export function parseNewTicket(raw: { category?: unknown; subject?: unknown; body?: unknown; pagePath?: unknown }): ParsedTicket {
  const category = raw.category;
  if (typeof category !== "string" || !(SUPPORT_CATEGORIES as readonly string[]).includes(category)) {
    return { ok: false, field: "category", message: "Alegeți tipul sesizării." };
  }
  const subject = typeof raw.subject === "string" ? raw.subject.trim() : "";
  if (!subject) return { ok: false, field: "subject", message: "Scrieți subiectul sesizării." };
  if (subject.length > SUPPORT_SUBJECT_MAX) {
    return { ok: false, field: "subject", message: `Subiectul are cel mult ${SUPPORT_SUBJECT_MAX} de caractere.` };
  }
  const body = typeof raw.body === "string" ? raw.body.trim() : "";
  if (!body) return { ok: false, field: "body", message: "Descrieți problema sau propunerea." };
  if (body.length > SUPPORT_BODY_MAX) {
    return { ok: false, field: "body", message: `Descrierea are cel mult ${SUPPORT_BODY_MAX} de caractere.` };
  }
  return {
    ok: true,
    value: { category: category as SupportCategory, subject, body, pagePath: cleanPagePath(raw.pagePath) },
  };
}

// What the cabinet's screens show (server → client props).

export type SupportTicketSummary = {
  id: string;
  number: number;
  category: SupportCategory;
  subject: string;
  status: SupportStatus;
  lastMessageAt: string; // ISO
  /** A reply from the other side not read yet. */
  unread: boolean;
};

export type SupportMessage = {
  id: string;
  author: SupportAuthor;
  authorName: string;
  body: string;
  createdAt: string; // ISO
};

export type SupportThread = SupportTicketSummary & {
  pagePath: string | null;
  createdAt: string; // ISO
  messages: SupportMessage[];
};
