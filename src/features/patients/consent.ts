// Consent kinds (FR-007) — shared between the server actions and the UI.
// Lives outside actions.ts because "use server" modules may only export
// async functions.

export const CONSENT_KINDS = [
  "gdpr_contact",
  "gdpr_health_data",
  "audio_recording",
] as const;

export type ConsentKind = (typeof CONSENT_KINDS)[number];
