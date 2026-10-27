// The Notă de la medic (ticket #92): what a Medic writes, or approves from the
// assistant, for the Pacient, shown in the portal's Fișa. Client-safe limits.

export const NOTE_MAX = 4000;

/** A text worth sending: trimmed, not empty, not over the limit. */
export function cleanNote(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const body = raw.trim();
  return body.length > 0 && body.length <= NOTE_MAX ? body : null;
}

/** Said in the Fișa and by the assistant while the patient portal is off. */
export const NOTES_OFF_RO = "Notele către pacienți ajung în portalul pacientului, care nu este încă pornit.";
