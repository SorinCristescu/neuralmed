// The Voce switch as it travels (0103). Client-safe and pure: the platform
// table renders it, the demo parses it off the wire. WhatsApp is gone
// (ADR-0002); Voce is the only Twilio service left.

export type TwilioService = "voice";
export type ServiceSwitches = Record<TwilioService, boolean>;

export const SERVICE_LABEL: Record<TwilioService, string> = {
  voice: "Voce",
};

/**
 * `{ voice }` as a boolean, or null for anything else. Extra fields are
 * ignored: a production app not yet redeployed still sends `whatsapp`.
 */
export function parseServiceSwitches(body: unknown): ServiceSwitches | null {
  if (!body || typeof body !== "object") return null;
  const { voice } = body as Record<string, unknown>;
  return typeof voice === "boolean" ? { voice } : null;
}
