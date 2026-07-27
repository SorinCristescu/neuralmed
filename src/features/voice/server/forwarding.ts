import "server-only";

import { eq } from "drizzle-orm";

import { DEFAULT_NO_ANSWER_SECONDS } from "@/features/reception/carriers";
import { requireTier } from "@/lib/auth/requireTier";
import { db1 } from "@/lib/db/tier1/client";
import { cabinetTelephony } from "@/lib/db/tier1/schema";

// Conditional call-forwarding setup (TASK-075, FR-020, brief §9.4).
//
// This is the step that makes the AI a FALLBACK rather than the primary line
// (Invariant #1): the cabinet keeps its own number at its carrier and points
// only UNANSWERED calls at the number we provisioned. The cabinet performs
// this at its carrier — we can only hand them the exact codes.

export type ForwardingCode = {
  key: string;
  label: string;
  code: string;
  note?: string;
};

export type Carrier = "orange" | "vodafone" | "digi" | "telekom";

// The GSM supplementary-service codes are a standard (3GPP TS 22.030) and are
// identical across Romanian carriers; what differs is the ring timer, which
// several carriers only accept in 5-second steps, and Digi's habit of
// requiring the national format rather than +40.
const CARRIER_NOTES: Record<Carrier, string> = {
  orange:
    "Orange acceptă temporizarea în trepte de 5 secunde (5–30). Verificați cu *#61# după activare.",
  vodafone:
    "Vodafone acceptă temporizarea în trepte de 5 secunde (5–30). Verificați cu *#61#.",
  digi: "Digi cere de regulă numărul în format național (07…) în locul formatului +40.",
  telekom:
    "Telekom aplică o temporizare implicită de 15 secunde dacă nu specificați una.",
};

/**
 * Codes the cabinet dials on ITS OWN phone. `seconds` is the ring time before
 * the call forwards — it is what preserves human-reception priority.
 */
export function forwardingCodes(
  twilioNumber: string,
  carrier?: Carrier,
  seconds = DEFAULT_NO_ANSWER_SECONDS,
): ForwardingCode[] {
  // Digi rejects the +40 form on the supplementary-service code.
  const nr =
    carrier === "digi" && twilioNumber.startsWith("+40")
      ? `0${twilioNumber.slice(3)}`
      : twilioNumber;
  // The GSM timer field only accepts multiples of 5, capped at 30.
  const t = Math.min(30, Math.max(5, Math.round(seconds / 5) * 5));

  return [
    {
      key: "no_answer",
      label: "Redirecționare la neridicat (principala)",
      code: `**61*${nr}**${t}#`,
      note: carrier ? CARRIER_NOTES[carrier] : undefined,
    },
    { key: "busy", label: "Redirecționare când sunați ocupat", code: `**67*${nr}#` },
    {
      key: "unreachable",
      label: "Redirecționare când telefonul e indisponibil",
      code: `**62*${nr}#`,
    },
    { key: "check", label: "Verificare redirecționări active", code: "*#61#" },
    { key: "cancel", label: "Anulează toate redirecționările", code: "##002#" },
  ];
}

export type VoiceForwarding =
  | {
      premium: true;
      voiceNumber: string | null; // null until we provision the number
      forwardingVerified: boolean;
      codes: ForwardingCode[];
    }
  | { premium: false };

export async function getVoiceForwarding(
  practiceId: string,
): Promise<VoiceForwarding> {
  const gate = await requireTier(practiceId, "premium");
  if (!gate.ok) return { premium: false };

  const [row] = await db1
    .select({
      twilioNumber: cabinetTelephony.twilioNumber,
      carrier: cabinetTelephony.carrier,
      noAnswerSeconds: cabinetTelephony.noAnswerSeconds,
      forwardingVerified: cabinetTelephony.forwardingVerified,
    })
    .from(cabinetTelephony)
    .where(eq(cabinetTelephony.practiceId, practiceId))
    .limit(1);

  const voiceNumber = row?.twilioNumber ?? null;
  return {
    premium: true,
    voiceNumber,
    forwardingVerified: row?.forwardingVerified ?? false,
    codes: voiceNumber
      ? forwardingCodes(
          voiceNumber,
          (row?.carrier as Carrier | null) ?? undefined,
          row?.noAnswerSeconds ?? DEFAULT_NO_ANSWER_SECONDS,
        )
      : [],
  };
}
