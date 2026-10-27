// Notificări rows built from tasks: the line under the title and where the
// row leads. Pure, so the shapes are tested without a session.

/** The line under a task's title. */
export function taskDetail(source: string, detail: Record<string, unknown>): string | null {
  const d = detail as {
    matched?: string;
    patientPhone?: string;
    reason?: string;
    details?: string;
    patientName?: string;
    startsAtLocal?: string;
    dictatedEmail?: string;
  };
  const parts = [
    d.matched ? `cuvânt-cheie: „${d.matched}"` : null,
    // A missing email says whose, and which Programare it came with.
    source === "missing_email" ? (d.patientName ?? null) : null,
    source === "missing_email" && d.startsAtLocal ? `programat ${d.startsAtLocal}` : null,
    // Read back on the phone, not on the Fișă: Recepția confirms it.
    source === "missing_email" && d.dictatedEmail ? `email dictat la telefon, neconfirmat: ${d.dictatedEmail}` : null,
    d.reason ?? null,
    // A portal link names the records on the contact: who to call about.
    source === "portal_link" ? (d.details ?? null) : null,
    d.patientPhone ?? null,
  ].filter((p): p is string => Boolean(p));
  return parts.length > 0 ? parts.join(" · ") : null;
}

/**
 * «Lipsește emailul» and «Email greșit la pacient» open the Pacient's Fișă,
 * where the email is recorded.
 */
export function taskHref(source: string, detail: Record<string, unknown>): string | null {
  const patientId = (detail as { patientId?: unknown }).patientId;
  const opensFisa = source === "missing_email" || source === "portal_link";
  return opensFisa && typeof patientId === "string" ? `/patients/${patientId}` : null;
}
