import { JOIN_CLOSES_AFTER_MINUTES } from "@/features/telemedicine/call-window";

// The chat of a Teleconsultație (#254, plan T5, Q-B11). Pure and client-safe:
// the composer checks before uploading, the server checks again.

export const CHAT_MAX_FILES = 3;
export const CHAT_MAX_BYTES = 10 * 1024 * 1024;
export const CHAT_MAX_BODY = 2000;
export const CHAT_MIMES = ["image/jpeg", "image/png", "application/pdf"] as const;
export const CHAT_ACCEPT = CHAT_MIMES.join(",");

/** Open from the booking until the call ends: its outcome, or the end of its window. */
export function chatOpen(
  a: { status: string; endsAt: Date; outcome: string | null },
  now: Date = new Date(),
): boolean {
  if (a.outcome) return false;
  if (a.status !== "booked" && a.status !== "confirmed") return false;
  return now.getTime() < a.endsAt.getTime() + JOIN_CLOSES_AFTER_MINUTES * 60_000;
}

/** Why these files cannot be sent, or null when they can. */
export function checkChatFiles(files: { mime: string; size: number }[]): string | null {
  if (files.length > CHAT_MAX_FILES) return `Atașați cel mult ${CHAT_MAX_FILES} fișiere.`;
  for (const f of files) {
    if (!(CHAT_MIMES as readonly string[]).includes(f.mime)) return "Atașați doar imagini (JPEG, PNG) sau PDF.";
    if (!(f.size > 0)) return "Un fișier este gol.";
    if (f.size > CHAT_MAX_BYTES) return "Un fișier are cel mult 10 MB.";
  }
  return null;
}

/** The file's own name, without a path or markup characters, at most 120 characters. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  const clean = base.replace(/[<>:"|?*\u0000-\u001f]/g, "").trim();
  if (!clean) return "fișier";
  if (clean.length <= 120) return clean;
  const dot = clean.lastIndexOf(".");
  const ext = dot > 0 && clean.length - dot <= 8 ? clean.slice(dot) : "";
  return clean.slice(0, 120 - ext.length) + ext;
}
