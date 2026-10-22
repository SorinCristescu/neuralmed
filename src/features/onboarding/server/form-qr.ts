import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

import { mintAccessKey } from "@/features/onboarding/server/access-keys";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments } from "@/lib/db/tier1/schema";

// «Arată codul QR» (plan Pas 6): the front desk puts a 10-minute code on its
// screen; the tablet scans it, or the patient opens it on their phone.
//
// The code presents the appointment's invitation. A patient who never got one
// (no phone, no e-mail, or who chose «la cabinet» on the phone, which revokes
// it) gets one here, WITHOUT an address: the sender skips it (it has nowhere
// to send), it exists only so this code has something to open. It lives until
// the day after the visit.

export type ScreenKeyResult =
  | { ok: true; url: string; expiresAt: Date }
  | { ok: false; reason: "gone" | "nothing_pending" };

const CLOSED = new Set(["cancelled", "completed", "no_show"]);

export async function screenKeyForAppointment(
  ctx: PracticeContext,
  appointmentId: string,
): Promise<ScreenKeyResult> {
  const [appt] = await db1
    .select({
      id: appointments.id,
      patientRef: appointments.patientRef,
      status: appointments.status,
      endsAt: appointments.endsAt,
    })
    .from(appointments)
    .where(and(eq(appointments.id, appointmentId), eq(appointments.practiceId, ctx.practiceId)))
    .limit(1);
  if (!appt?.patientRef || CLOSED.has(appt.status)) return { ok: false, reason: "gone" };
  const patientId = appt.patientRef;

  const invitationId = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "invitation.write",
      resourceTable: "tier2.patient_invitation",
      patientId,
    },
    async (tx) => {
      const pending = (await tx.execute(sql`
        select 1 from tier2.form_assignment
        where patient_id = ${patientId}
          and practice_id = ${ctx.practiceId}
          and appointment_ref = ${appointmentId}
          and status in ('pending', 'in_progress')
        limit 1
      `)) as unknown as unknown[];
      if (pending.length === 0) return null;

      const live = (await tx.execute(sql`
        select id from tier2.patient_invitation
        where appointment_ref = ${appointmentId}
          and practice_id = ${ctx.practiceId}
          and status in ('sent', 'opened')
          and expires_at > now()
        order by created_at desc
        limit 1
      `)) as unknown as { id: string }[];
      if (live[0]) return live[0].id;

      // token_hash is NOT NULL and unique; nobody ever holds this secret, the
      // keys in form_access_key are what open the invitation.
      const unused = createHash("sha256").update(randomBytes(32)).digest("hex");
      const until = new Date(
        Math.max(appt.endsAt.getTime(), Date.now()) + 86_400_000,
      );
      const created = (await tx.execute(sql`
        insert into tier2.patient_invitation
          (patient_id, practice_id, appointment_ref, token_hash, expires_at)
        values (${patientId}, ${ctx.practiceId}, ${appointmentId}, ${unused},
                ${until.toISOString()}::timestamptz)
        returning id
      `)) as unknown as { id: string }[];
      return created[0].id;
    },
  );
  if (!invitationId) return { ok: false, reason: "nothing_pending" };

  const minted = await mintAccessKey({
    practiceId: ctx.practiceId,
    invitationId,
    purpose: "screen",
    createdBy: ctx.memberId || null,
  });
  if (!minted) return { ok: false, reason: "gone" };
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return { ok: true, url: `${base}/f/${minted.key}`, expiresAt: minted.expiresAt };
}
