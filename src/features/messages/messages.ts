// The Mesaje between a Pacient and the Recepție (ticket #90): administrative
// matters only. Pure and client-safe: the portal's thread and the cabinet's
// inbox show the same banner and accept the same length.

/** Shown above every thread, on both sides, always. */
export const MESSAGE_BANNER =
  "Doar pentru programări și întrebări administrative. Nu scrieți simptome sau întrebări medicale. Pentru urgențe sunați la 112.";

/** «Răspuns standard: programați o consultație»: the Recepție's answer to a medical question. */
export const STANDARD_REPLY =
  "Bună ziua! Pentru această întrebare este nevoie de o consultație cu medicul. Vă rugăm să vă programați din portal, la Programări › Programare nouă, sau să sunați la cabinet. Vă mulțumim!";

export const MESSAGE_MAX = 2000;

export type MessageAuthor = "patient" | "practice";

export type ThreadMessage = {
  id: string;
  author: MessageAuthor;
  body: string;
  createdAt: string; // ISO
  /** Who wrote it, as the reader is told: the member's name, or «Recepția» to the patient. */
  authorName: string | null;
};

/** A text worth sending: trimmed, not empty, not over the limit. */
export function cleanMessage(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const body = raw.trim();
  return body.length > 0 && body.length <= MESSAGE_MAX ? body : null;
}

/** The thread's first line in a list: «Dumneavoastră: …» for one's own side. */
export function previewOf(last: { author: MessageAuthor; body: string } | null, mine: MessageAuthor): string | null {
  if (!last) return null;
  const line = last.body.replace(/\s+/g, " ");
  return last.author === mine ? `Dumneavoastră: ${line}` : line;
}
