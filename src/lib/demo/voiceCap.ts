// Demo deployment: how many inbound calls the shared demo reception number
// answers per rolling 24 h, across all demo cabinets. Each call costs real
// Twilio, ElevenLabs and Claude money; above the cap callers hear the fixed
// "unavailable" message. DEMO_VOICE_DAILY_CALLS overrides the default.
export function demoVoiceDailyCalls(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DEMO_VOICE_DAILY_CALLS;
  const n = raw === undefined || raw.trim() === "" ? NaN : Number(raw);
  return Number.isInteger(n) && n >= 0 ? n : 20;
}
