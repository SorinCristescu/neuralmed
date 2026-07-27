// Shared assistant-voice types + helpers. The catalog itself now lives in the
// DB (tier1.voices, managed by the superAdmin on the platform); these are the
// pure, client-safe pieces that operate on a fetched list. Voice IDs are
// non-secret ElevenLabs identifiers; only ELEVENLABS_API_KEY is secret.

export type VoiceGender = "female" | "male";

export type Voice = {
  voiceId: string; // ElevenLabs voice id
  name: string;
  gender: VoiceGender;
  description: string;
};

export const DEFAULT_GENDER: VoiceGender = "female";

export function voicesByGender(list: readonly Voice[], gender: VoiceGender): Voice[] {
  return list.filter((v) => v.gender === gender);
}

export function findVoice(
  list: readonly Voice[],
  voiceId: string | null | undefined,
): Voice | undefined {
  return voiceId ? list.find((v) => v.voiceId === voiceId) : undefined;
}

// Fixed preview line — natural Romanian receptionist speech with a few medical
// terms so the doctor hears how clinical vocabulary is pronounced. The preview
// endpoint always speaks THIS (never user-supplied text).
export const VOICE_PREVIEW_TEXT =
  "Bună ziua! Sunt asistentul dumneavoastră. Domnul Popescu are programare la cardiologie mâine la ora zece. Nu uitați rețeta pentru hipertensiune și analizele de sânge — hemoleucograma și glicemia.";

// The RECEPTION preview is a different sample on purpose. The line above is
// spoken TO the doctor and names a patient and his condition — exactly the
// wrong register for a voice patients hear, and not something to play aloud
// at a reception desk. This one is what a caller actually gets: the mandatory
// self-identification (FR-016 / Invariant #2) plus what the agent can do.
export const RECEPTION_VOICE_PREVIEW_TEXT =
  "Bună ziua! Sunt asistentul automat al cabinetului. Vă pot ajuta să faceți o programare, să o mutați sau să o anulați. Spuneți-mi, vă rog, cu ce vă pot ajuta.";

/** Which sample a picker previews — they are not interchangeable. */
export type VoicePreviewVariant = "assistant" | "reception";

export function previewTextFor(variant: VoicePreviewVariant): string {
  return variant === "reception" ? RECEPTION_VOICE_PREVIEW_TEXT : VOICE_PREVIEW_TEXT;
}
