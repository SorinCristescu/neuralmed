"use server";

import { revalidatePath } from "next/cache";
import { sql } from "drizzle-orm";
import { z } from "zod";

import { sendInvitation } from "@/features/onboarding/server/dispatch";
import { canSchedule } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";

// «Retrimite linkul» from the patient profile (Pas 4). Sends the appointment's
// invitation again on the channels it has an address for. A resend adds a
// link; the one the patient already has keeps working (0102, access-keys.ts).

const schema = z.object({ patientId: z.uuid(), invitationId: z.uuid() });

const WHY: Record<string, string> = {
  no_channel:
    "Nu avem pe ce trimite linkul: pacientul nu are email, iar WhatsApp nu este configurat pentru cabinet sau canalele sunt oprite în setările de trimitere.",
  no_token: "Linkul nu a putut fi emis. Încercați din nou.",
  not_sent: "Mesajul nu a plecat. Verificați setările de trimitere a formularelor.",
  cancelled: "Programarea a fost anulată: linkul nu se mai trimite.",
};

export async function resendFormsLink(
  input: z.infer<typeof schema>,
): Promise<{ ok: true; channels: string[] } | { ok: false; message: string }> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Date invalide." };
  const ctx = await getPracticeContext();
  // Recepția sends forms too (spec #1, D18): the right to schedule suffices.
  if (!canSchedule(ctx)) return { ok: false, message: "Nu aveți acces la acest pacient." };

  const owned = (await runWithAuditedPracticeContext(
    ctx,
    { action: "invitation.read", patientId: parsed.data.patientId, resourceTable: "tier2.patient_invitation" },
    (tx) =>
      tx.execute(sql`
        select status, expires_at > now() as live
        from tier2.patient_invitation
        where id = ${parsed.data.invitationId}
          and patient_id = ${parsed.data.patientId}
          and practice_id = ${ctx.practiceId}
        limit 1
      `),
  )) as unknown as { status: string; live: boolean }[];
  const row = owned[0];
  if (!row) return { ok: false, message: "Invitația nu există." };
  if (row.status === "revoked") {
    return { ok: false, message: "Pacientul a ales să completeze formularele la cabinet." };
  }
  if (row.status === "completed") return { ok: false, message: "Formularele sunt deja completate." };
  if (!row.live) return { ok: false, message: "Invitația a expirat." };

  const result = await sendInvitation({ practiceId: ctx.practiceId, invitationId: parsed.data.invitationId });
  revalidatePath(`/patients/${parsed.data.patientId}`);
  return result.ok ? { ok: true, channels: result.channels } : { ok: false, message: WHY[result.reason] ?? WHY.not_sent };
}
