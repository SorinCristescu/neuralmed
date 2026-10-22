// The Voce / WhatsApp switches as they travel (0103). Client-safe and pure:
// the platform table renders them, the demo parses them off the wire.

export type TwilioService = "voice" | "whatsapp";
export type ServiceSwitches = Record<TwilioService, boolean>;

export const SERVICE_LABEL: Record<TwilioService, string> = {
  voice: "Voce",
  whatsapp: "WhatsApp",
};

/** `{ voice, whatsapp }` with both booleans, or null for anything else. */
export function parseServiceSwitches(body: unknown): ServiceSwitches | null {
  if (!body || typeof body !== "object") return null;
  const { voice, whatsapp } = body as Record<string, unknown>;
  return typeof voice === "boolean" && typeof whatsapp === "boolean" ? { voice, whatsapp } : null;
}
