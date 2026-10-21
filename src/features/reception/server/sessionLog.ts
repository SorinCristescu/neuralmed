import "server-only";

import { and, eq, sql } from "drizzle-orm";

import { hashCaller } from "@/features/reception/server/telephony";
import { db1 } from "@/lib/db/tier1/client";
import { receptionSession } from "@/lib/db/tier1/schema";

// Reception session log (brief §3, Invariant #8: every booking action is
// logged and auditable, with the confirmation step recorded).
//
// Tier 1 / non-PHI BY CONSTRUCTION, not by policy:
//   * the caller id is stored as a SHA-256 hash — enough to correlate one
//     caller's sessions, never enough to recover the number;
//   * `outcome` is a closed enum, so no free text can leak clinical detail;
//   * raw transcripts are PHI and are NOT stored here (brief §7) — only a
//     pointer, for the cases where one is retained under tier2 controls.
//
// Upsert-by-channel-ref: one call or one WhatsApp thread is ONE session row
// that gets updated, not a row per utterance.

export type ReceptionOutcome =
  | "booked"
  | "rescheduled"
  | "cancelled"
  | "reconfirmed"
  | "info_only"
  | "escalated_urgent"
  | "escalated_human"
  | "abandoned"
  | "refused_zrm";

export async function logReceptionSession(params: {
  practiceId: string;
  channel: "voice" | "whatsapp";
  fromPhone: string;
  channelRef: string;
  outcome?: ReceptionOutcome;
  appointmentId?: string | null;
  ended?: boolean;
}): Promise<string> {
  const [row] = await db1
    .insert(receptionSession)
    .values({
      practiceId: params.practiceId,
      channel: params.channel,
      fromHash: hashCaller(params.fromPhone),
      channelRef: params.channelRef,
      outcome: params.outcome ?? null,
      actionRef: params.appointmentId ?? null,
      endedAt: params.ended ? new Date() : null,
    })
    .onConflictDoUpdate({
      target: [
        receptionSession.practiceId,
        receptionSession.channel,
        receptionSession.channelRef,
      ],
      // The unique index is PARTIAL (channel_ref IS NOT NULL, 0051). Without
      // the same predicate Postgres finds no matching constraint and refuses
      // the insert — every phone session failed to log (live, 2026-10-21).
      targetWhere: sql`${receptionSession.channelRef} is not null`,
      set: {
        // A later turn must not blank an outcome already recorded — an
        // escalation followed by chatter is still an escalation.
        outcome: sql`coalesce(excluded.outcome, ${receptionSession.outcome})`,
        actionRef: sql`coalesce(excluded.action_ref, ${receptionSession.actionRef})`,
        endedAt: sql`coalesce(excluded.ended_at, ${receptionSession.endedAt})`,
        updatedAt: new Date(),
      },
    })
    .returning({ id: receptionSession.id });
  return row.id;
}

/** The live session id for a channel key, if one is open. */
export async function currentSessionId(params: {
  practiceId: string;
  channel: "voice" | "whatsapp";
  channelRef: string;
}): Promise<string | null> {
  const [row] = await db1
    .select({ id: receptionSession.id })
    .from(receptionSession)
    .where(
      and(
        eq(receptionSession.practiceId, params.practiceId),
        eq(receptionSession.channel, params.channel),
        eq(receptionSession.channelRef, params.channelRef),
      ),
    )
    .limit(1);
  return row?.id ?? null;
}

/**
 * Stamp the outcome of a session by id — used at commit time, where the
 * staged row already carries the session it belongs to. `action_ref` keeps
 * its first value; the outcome is overwritten deliberately (a booking after
 * an info question is a booking).
 */
export async function stampSessionOutcome(params: {
  sessionId: string;
  outcome: ReceptionOutcome;
  appointmentId?: string | null;
}): Promise<void> {
  await db1
    .update(receptionSession)
    .set({
      outcome: params.outcome,
      actionRef: sql`coalesce(${params.appointmentId ?? null}, ${receptionSession.actionRef})`,
      updatedAt: new Date(),
    })
    .where(eq(receptionSession.id, params.sessionId));
}

/**
 * Close a session at call end. A session that never reached any outcome is
 * an abandonment — but an outcome already recorded is never downgraded
 * (coalesce keeps 'booked' when the caller simply hangs up after).
 */
export async function endReceptionSession(params: {
  practiceId: string;
  channel: "voice" | "whatsapp";
  channelRef: string;
}): Promise<void> {
  await db1
    .update(receptionSession)
    .set({
      outcome: sql`coalesce(${receptionSession.outcome}, 'abandoned')`,
      endedAt: sql`coalesce(${receptionSession.endedAt}, now())`,
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(receptionSession.practiceId, params.practiceId),
        eq(receptionSession.channel, params.channel),
        eq(receptionSession.channelRef, params.channelRef),
      ),
    );
}
