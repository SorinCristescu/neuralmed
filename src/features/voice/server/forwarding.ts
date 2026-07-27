import "server-only";

import { eq } from "drizzle-orm";

import { requireTier } from "@/lib/auth/requireTier";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Operational voice-forwarding settings (TASK-075, FR-020). Surfaces the
// practice's NeuralMed voice number + the carrier conditional-forwarding
// codes (docs/runbooks/phone-forwarding.md) — but ONLY when the practice is
// Premium (the fallback is premium-gated). All tier1.

export type ForwardingCode = { key: string; label: string; code: string };

// The standardized GSM supplementary-service codes, with <NR> substituted.
export function forwardingCodes(voiceNumber: string): ForwardingCode[] {
  const nr = voiceNumber;
  return [
    { key: "no_answer", label: "Redirecționare la neridicat", code: `**61*${nr}#` },
    { key: "busy", label: "Redirecționare când sunați ocupat", code: `**67*${nr}#` },
    { key: "unreachable", label: "Redirecționare când telefonul e indisponibil", code: `**62*${nr}#` },
    { key: "cancel", label: "Anulează toate redirecționările", code: `##002#` },
  ];
}

export type VoiceForwarding =
  | {
      premium: true;
      voiceNumber: string | null; // null until the founder assigns the number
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
      receptionPhone: practices.receptionPhone,
      receptionPhoneActive: practices.receptionPhoneActive,
    })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  // Forwarding codes are only meaningful once the number actually receives
  // calls — publishing them for a pending number would tell the practice to
  // forward their line into a dead end.
  const voiceNumber = row?.receptionPhoneActive ? (row.receptionPhone ?? null) : null;
  return {
    premium: true,
    voiceNumber,
    codes: voiceNumber ? forwardingCodes(voiceNumber) : [],
  };
}
