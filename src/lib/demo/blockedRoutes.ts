// Routes the demo deployment (DEMO_MODE=1) switches off. Read by src/proxy.ts.
//
// Blocked: the platform control plane, the patient portal, the kiosk and
// every inbound webhook that would mirror or act on REAL accounts (Clerk org
// sync, Stripe, Twilio WhatsApp and message status).
//
// Allowed on purpose: the inbound VOICE call (/api/webhooks/twilio/voice) and
// the voice relay's turn endpoint (/api/voice/turn), so a prospect can phone
// the demo cabinet's number. Both fail closed without their secrets
// (TWILIO_AUTH_TOKEN, VOICE_RELAY_SECRET), and every outbound send the call
// triggers is still refused by the demo fetch guard (src/lib/demo/mode.ts).
// The ElevenLabs STT webhook stays too: the demo scribe needs it.

export const DEMO_BLOCKED_PAGES = [
  "/platform(.*)",
  "/portal(.*)",
  "/kiosk(.*)",
  "/onboarding(.*)",
  // Creating a cabinet would create a REAL Clerk organization.
  "/organizations(.*)",
];

export const DEMO_BLOCKED_API = [
  "/api/webhooks/clerk(.*)",
  "/api/webhooks/stripe(.*)",
  "/api/webhooks/twilio/whatsapp(.*)",
  "/api/webhooks/twilio/status(.*)",
  "/api/agent/(.*)",
];
