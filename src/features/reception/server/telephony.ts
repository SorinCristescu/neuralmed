import "server-only";

import { createHash } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony, practices } from "@/lib/db/tier1/schema";
import { serviceEnabled } from "@/features/platform/serviceSwitches";

// Cabinet resolution + the compliance gate that stands in front of the voice
// pipeline (brief §1, §6.1, Invariant #6).
//
// `To` is the ONLY identifier Romanian carriers deliver reliably on a
// forwarded call — ForwardedFrom is not — so every cabinet has its own Twilio
// number and To → cabinet is an exact lookup. A cabinet is resolvable only
// while ai_reception_enabled is true: a provisioned-but-not-launched number
// must never capture traffic.

export type CabinetContext = {
  practiceId: string;
  practiceName: string;
  greetingName: string;
  agentVoiceId: string | null;
  twilioNumber: string | null;
  noAnswerSeconds: number;
};

function rowToContext(row: {
  practiceId: string;
  practiceName: string;
  greetingName: string | null;
  agentVoiceId: string | null;
  twilioNumber: string | null;
  noAnswerSeconds: number;
}): CabinetContext {
  return {
    practiceId: row.practiceId,
    practiceName: row.practiceName,
    // The spoken identity falls back to the practice name so a cabinet that
    // never customised its greeting still identifies itself correctly.
    greetingName: row.greetingName?.trim() || row.practiceName,
    agentVoiceId: row.agentVoiceId,
    twilioNumber: row.twilioNumber,
    noAnswerSeconds: row.noAnswerSeconds,
  };
}

const SELECTION = {
  practiceId: cabinetTelephony.practiceId,
  practiceName: practices.name,
  greetingName: cabinetTelephony.greetingName,
  agentVoiceId: cabinetTelephony.agentVoiceId,
  twilioNumber: cabinetTelephony.twilioNumber,
  noAnswerSeconds: cabinetTelephony.noAnswerSeconds,
};

/** Inbound voice: the dialled Twilio number → the cabinet that owns it. */
export async function resolveCabinetByNumber(
  twilioNumber: string,
): Promise<CabinetContext | null> {
  const [row] = await db1
    .select(SELECTION)
    .from(cabinetTelephony)
    .innerJoin(practices, eq(practices.id, cabinetTelephony.practiceId))
    .where(
      and(
        eq(cabinetTelephony.twilioNumber, twilioNumber),
        eq(cabinetTelephony.aiReceptionEnabled, true),
      ),
    )
    .limit(1);
  return row ? rowToContext(row) : null;
}

/** Inbound WhatsApp: the receiving sender id → the cabinet that owns it. */
export async function resolveCabinetByWhatsAppSender(
  senderId: string,
): Promise<CabinetContext | null> {
  const [row] = await db1
    .select(SELECTION)
    .from(cabinetTelephony)
    .innerJoin(practices, eq(practices.id, cabinetTelephony.practiceId))
    .where(
      and(
        eq(cabinetTelephony.whatsappSenderId, senderId),
        eq(cabinetTelephony.aiReceptionEnabled, true),
      ),
    )
    .limit(1);
  return row ? rowToContext(row) : null;
}

/**
 * The outbound WhatsApp sender for a practice — null when reception is not
 * live OR when no WhatsApp sender is registered.
 *
 * ⚠️ There is deliberately NO fallback to `twilioNumber`. A voice number in
 * the From field is rejected by Twilio with error 63007 ("no channel for the
 * From address"), so falling back turns "this cabinet cannot do WhatsApp"
 * into a failed send with a misleading cause. Same rule as send-reminders.ts.
 */
export async function outboundSenderFor(
  practiceId: string,
): Promise<string | null> {
  // Platform → Clienți «WhatsApp» off (0103): no sender, so callers treat
  // the cabinet as one that cannot do WhatsApp and make nothing for it.
  if (!(await serviceEnabled(practiceId, "whatsapp"))) return null;
  const [row] = await db1
    .select({
      whatsapp: cabinetTelephony.whatsappSenderId,
      enabled: cabinetTelephony.aiReceptionEnabled,
    })
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, practiceId))
    .limit(1);
  return row?.enabled ? (row.whatsapp ?? null) : null;
}

// ---------------------------------------------------------------------------
// ZRM gate (Invariant #6)
// ---------------------------------------------------------------------------

// Patient audio is PHI. The gate itself lives in @/lib/messaging/zrm, which
// also emits enable_logging=false on every ElevenLabs call — the attestation
// and the wire parameter must move together, or the flag would look
// compliant while requests were still being retained.
//
// Re-exported here because this is where the reception code reaches for it.
export { zrmConfirmed } from "@/lib/messaging/zrm";

/** Hash a caller id for the session log — correlatable, never reversible. */
export function hashCaller(phone: string): string {
  return createHash("sha256").update(phone).digest("hex");
}
