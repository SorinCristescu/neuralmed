import "server-only";

import { createHash } from "node:crypto";

import { and, eq } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony, practices } from "@/lib/db/tier1/schema";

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

/** The outbound sender for a practice — null when reception is not live. */
export async function outboundSenderFor(
  practiceId: string,
): Promise<string | null> {
  const [row] = await db1
    .select({
      number: cabinetTelephony.twilioNumber,
      enabled: cabinetTelephony.aiReceptionEnabled,
    })
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, practiceId))
    .limit(1);
  return row?.enabled ? (row.number ?? null) : null;
}

// ---------------------------------------------------------------------------
// ZRM gate (Invariant #6)
// ---------------------------------------------------------------------------

// Patient audio is PHI. ElevenLabs may only process it under Zero Retention
// Mode, which is an Enterprise-only account setting we cannot verify from
// code — so it is asserted explicitly by an operator and FAILS CLOSED.
//
// Deliberately env-level, not per-cabinet: ZRM is a property of the
// ElevenLabs ACCOUNT, and every cabinet's audio goes through the same one. A
// per-cabinet flag would imply an isolation that does not exist.
//
// Scope: the voice path only. WhatsApp carries no audio to ElevenLabs.
export function zrmConfirmed(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.ELEVENLABS_ZRM_CONFIRMED === "1";
}

/** Hash a caller id for the session log — correlatable, never reversible. */
export function hashCaller(phone: string): string {
  return createHash("sha256").update(phone).digest("hex");
}
