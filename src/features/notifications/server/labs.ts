import "server-only";

import { eq } from "drizzle-orm";
import { sql } from "drizzle-orm";

import {
  sendPracticeWhatsApp,
  type OutboundTransport,
} from "@/features/reception/server/messages";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { outboundSenderFor } from "@/features/reception/server/telephony";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// Lab result availability notification (TASK-094, HITL: 🔴+⚪). The mix,
// literally: the trigger is the physician's CONFIRM action (🔴 — this
// module is only ever called after confirmLabResultForContext succeeds),
// and the content is a FIXED template (⚪) that announces AVAILABILITY
// ONLY — no test name, no value, no interpretation. Interpretation stays
// with the physician, in the consultation.

import { labAvailabilityBody } from "@/features/notifications/labMessage";
import { readMessageSubject } from "@/features/patients/server/messageSubject";

export { labAvailabilityBody };

export async function sendLabAvailabilityNotification(
  ctx: PracticeContext,
  params: { patientId: string },
  transport?: OutboundTransport,
): Promise<{ sent: boolean; reason?: string }> {
  const practice = await db1.query.practices.findFirst({
    where: eq(practices.id, ctx.practiceId),
    columns: { name: true },
  });
  if (!practice) return { sent: false, reason: "no_practice" };
  const sender = await outboundSenderFor(ctx.practiceId);
  if (!sender) {
    return { sent: false, reason: "no_reception_number" };
  }

  const phoneRows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "patient.read",
      resourceTable: "tier2.patients",
      patientId: params.patientId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select phone from tier2.patients where id = ${params.patientId}
      `)) as unknown as { phone: string | null }[],
  );
  const phone = phoneRows[0]?.phone;
  if (!phone) return { sent: false, reason: "no_phone" };
  // A minor (spec #1, D10): the Aparținător reads it, so it names the child.
  const forChild = (await readMessageSubject(ctx.practiceId, params.patientId).catch(() => null))?.child ?? null;

  const delivered = await sendPracticeWhatsApp(
    {
      practiceId: ctx.practiceId,
      fromNumber: sender,
      patientPhone: phone,
      body: labAvailabilityBody(practice.name, forChild),
    },
    transport,
  );
  return { sent: delivered };
}
