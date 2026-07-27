// Zero Retention Mode (Invariant #6).
//
// TWO halves, and both are required — this module exists because having only
// the first is worse than having neither, since it looks compliant:
//
//   1. ELEVENLABS_ZRM_CONFIRMED=1 — an operator ATTESTATION that ZRM is
//      contractually enabled on the ElevenLabs account. Enterprise-only, and
//      not verifiable from code, which is why a human has to assert it.
//   2. enable_logging=false on every request carrying patient audio or text.
//      This is how ZRM is actually requested on the raw API; the account
//      being eligible does nothing on its own.
//
// Pure module (no "server-only") on purpose: the voice relay is a plain Node
// process outside Next, and it synthesises speech too.

/** Has an operator asserted that the ElevenLabs account is under ZRM? */
export function zrmConfirmed(env: NodeJS.ProcessEnv = process.env): boolean {
  // Exactly "1". Near-misses like "true"/"yes" must NOT enable a path that
  // sends patient audio to a vendor.
  return env.ELEVENLABS_ZRM_CONFIRMED === "1";
}

/**
 * The `enable_logging` value to send with a request. Under ZRM this is
 * `false`, which is what makes ElevenLabs drop the audio and transcript
 * immediately rather than retaining them.
 */
export function loggingEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return !zrmConfirmed(env);
}
