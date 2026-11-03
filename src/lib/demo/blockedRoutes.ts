// Routes the demo deployment (DEMO_MODE=1) switches off. Read by src/proxy.ts.
//
// Blocked: the platform control plane, the kiosk and
// every inbound webhook that would mirror or act on REAL accounts (Clerk org
// sync, Stripe and Twilio message status).
//
// Allowed on purpose: the patient portal, seen as the demo Pacient persona
// (#95, src/lib/demo/patient.ts). The inbound VOICE call (/api/webhooks/twilio/voice) and
// the voice relay's turn endpoint (/api/voice/turn), so a prospect can phone
// the demo cabinet's number. Both fail closed without their secrets
// (TWILIO_AUTH_TOKEN, VOICE_RELAY_SECRET), and every outbound send the call
// triggers is still refused by the demo fetch guard (src/lib/demo/mode.ts).
// The ElevenLabs STT webhook stays too: the demo scribe needs it.

export const DEMO_BLOCKED_PAGES = [
  "/platform(.*)",
  "/kiosk(.*)",
  "/onboarding(.*)",
  // Creating a cabinet would create a REAL Clerk organization.
  "/organizations(.*)",
];

export const DEMO_BLOCKED_API = [
  "/api/webhooks/clerk(.*)",
  "/api/webhooks/stripe(.*)",
  "/api/webhooks/twilio/status(.*)",
  "/api/agent/(.*)",
  // Suport (#228): the demo relays sesizări TO production and serves none.
  "/api/support/(.*)",
];

// Pages whose forms only work on the real site. On the demo deployment a
// demo request or a newsletter sign-up lands in the DEMO database, where no
// e-mail, automation or team notification ever runs — the visitor saw
// «trimis» and nobody heard of it (2026-10-21). They open on the real site.
export const DEMO_REDIRECT_TO_MAIN = ["/contact(.*)"];

/** Where the real site lives, for the demo deployment's redirects. */
export function mainSiteUrl(env: Record<string, string | undefined> = process.env): string {
  return (env.MAIN_SITE_URL?.trim() || "https://neuralmed.io").replace(/\/$/, "");
}
