import { readMessageSubject } from "@/features/patients/server/messageSubject";
import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { sql } from "drizzle-orm";

import {
  sendPracticeWhatsApp,
  type OutboundTransport,
} from "@/features/reception/server/messages";
import { quickReplyPrompt } from "@/features/followup/server/quick-reply";
import { toE164 } from "@/lib/phone";
import { parseFormSchema } from "@/features/forms/schema";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import {
  cabinetTelephony,
  formTemplateVersions,
  practices,
} from "@/lib/db/tier1/schema";

import { inngest } from "./client";

// Send-followups cron (TASK-061, FR-022), cron */15 like send-reminders.
//
// Exactly-once via claim-first: one UPDATE stamps status='sent'+sent_at AND
// selects due rows, so overlapping runs can't both send. A send failure
// reverts THIS row to 'scheduled' (retry next run) — reminders' discipline.
//
// followups is tier2 and RLS is practice-scoped, so the cron can't sweep
// across practices in one query (tier1_worker/tier2_worker has no
// BYPASSRLS). It enumerates practices from tier1, then opens a member-less
// SYSTEM context per practice to claim + send that practice's due rows.

type Claimed = {
  id: string;
  patient_id: string;
  template_version_id: string;
};

async function claimDue(practiceId: string, nowIso: string): Promise<Claimed[]> {
  return runWithAuditedSystemContext(
    practiceId,
    { action: "followup.write", resourceTable: "tier2.followups" },
    async (tx) =>
      (await tx.execute(sql`
        update tier2.followups
        set status = 'sent', sent_at = now()
        where practice_id = ${practiceId}
          and status = 'scheduled'
          and scheduled_at <= ${nowIso}::timestamptz
        returning id, patient_id, template_version_id
      `)) as unknown as Claimed[],
  );
}

async function patientPhone(
  practiceId: string,
  patientId: string,
): Promise<string | null> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "patient.read", resourceTable: "tier2.patients", patientId },
    async (tx) =>
      (await tx.execute(sql`
        select phone from tier2.patients where id = ${patientId}
      `)) as unknown as { phone: string | null }[],
  );
  return rows[0]?.phone ?? null;
}

// The follow-up's opening question = the first non-section field label of
// the followup form (tier1, non-PHI). Falls back to a generic check-in.
export function followupQuestion(schema: unknown, forChild?: string | null): string {
  const parsed = parseFormSchema(schema);
  const field = parsed.success
    ? parsed.data.fields.find((f) => f.type !== "section")
    : undefined;
  // A minor (spec #1, D10): the Aparținător answers about the child.
  return field?.label ?? (forChild ? `Cum se simte ${forChild} după consultație?` : "Cum vă simțiți după consultație?");
}

async function revert(practiceId: string, followupId: string): Promise<void> {
  await runWithAuditedSystemContext(
    practiceId,
    { action: "followup.write", resourceTable: "tier2.followups", resourceId: followupId },
    (tx) =>
      tx.execute(sql`
        update tier2.followups set status = 'scheduled', sent_at = null
        where id = ${followupId}
      `),
  );
}

export async function sendDueFollowups(
  opts: {
    now?: Date;
    transport?: OutboundTransport;
    // Optional practice filter — a shard key for the cron (and the seam
    // isolation tests use to scope to their own practice). Omitted =
    // every practice with a WhatsApp number.
    practiceIds?: string[];
  } = {},
): Promise<{ sent: number }> {
  const nowIso = (opts.now ?? new Date()).toISOString();
  let sent = 0;

  // ponytail: per-practice scan (tier2 RLS forbids a cross-practice sweep);
  // shard via practiceIds if the practice count outgrows a 15-min window.
  const practiceRows = await db1
    .select({
      id: practices.id,
      // The WhatsApp sender, never the voice number — see send-reminders.ts.
      receptionPhone: cabinetTelephony.whatsappSenderId,
    })
    .from(practices)
    .innerJoin(
      cabinetTelephony,
      eq(cabinetTelephony.practiceId, practices.id),
    )
    .where(
      // Filter on the WhatsApp sender — the column we actually send from.
      // Filtering on twilio_number (the voice line) claimed rows for
      // voice-only practices and then dropped them unsent, permanently.
      opts.practiceIds
        ? and(
            isNotNull(cabinetTelephony.whatsappSenderId),
            inArray(practices.id, opts.practiceIds),
          )
        : isNotNull(cabinetTelephony.whatsappSenderId),
    );

  for (const practice of practiceRows) {
    const claimed = await claimDue(practice.id, nowIso);
    for (const f of claimed) {
      const stored = await patientPhone(practice.id, f.patient_id);
      // A minor (spec #1, D10): the Aparținător answers about the child.
      const forChild = (await readMessageSubject(practice.id, f.patient_id).catch(() => null))?.child ?? null;
      const phone = stored ? toE164(stored) : null;
      if (!phone || !practice.receptionPhone) {
        console.warn(
          `[followups] ${f.id}: no deliverable phone — left sent (won't retry)`,
        );
        continue;
      }
      const [ver] = await db1
        .select({ schema: formTemplateVersions.schema })
        .from(formTemplateVersions)
        .where(eq(formTemplateVersions.id, f.template_version_id))
        .limit(1);
      const body =
        `${followupQuestion(ver?.schema, forChild)}\n\n${quickReplyPrompt()}`;
      try {
        const ok = await sendPracticeWhatsApp(
          {
            practiceId: practice.id,
            fromNumber: practice.receptionPhone,
            patientPhone: phone,
            body,
          },
          opts.transport,
        );
        if (ok) sent++;
        else await revert(practice.id, f.id); // transport skipped (no creds)
      } catch (err) {
        console.error(
          `[followups] send failed for ${f.id} — will retry next run:`,
          err instanceof Error ? err.message : err,
        );
        await revert(practice.id, f.id);
      }
    }
  }
  return { sent };
}

export const sendFollowups = inngest.createFunction(
  { id: "send-followups", triggers: [{ cron: "*/15 * * * *" }] },
  async ({ step }) => {
    const result = await step.run("send-due-followups", () => sendDueFollowups());
    return { ok: true, ...result };
  },
);
