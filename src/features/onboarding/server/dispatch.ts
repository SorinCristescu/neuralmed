import "server-only";

import { dispatchSettingsFrom } from "@/features/onboarding/dispatch-settings";

import { sql } from "drizzle-orm";

import { sendViaResend } from "@/features/notifications/server/email";
import { issueLinkToken } from "@/features/onboarding/server/invitation";
import { sendPracticeWhatsApp } from "@/features/reception/server/messages";
import { outboundSenderFor } from "@/features/reception/server/telephony";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { eq } from "drizzle-orm";

// Delivering the invitation — the half 0069 never had.
//
// ⚠️ THE MESSAGE BODY CARRIES NO CLINICAL CONTENT. Not the form names, not the
// reason a form is owed, not the appointment. "Your practice needs a few things
// before your visit, here is the link" and nothing else: a WhatsApp preview on a
// lock screen, or an email subject line in a shared inbox, is read by whoever
// holds the phone. The forms themselves are behind the token.
//
// ⚠️ THE TOKEN IS MINTED HERE, at the moment of sending. token_hash is stored
// hashed, so the plaintext exists only when it is generated — there is no
// "look up the link later". A resend rotates the secret and the previous link
// dies, which is the safer default for a link that reaches a phone.

export type DispatchOutcome =
  | { ok: true; channels: string[] }
  | { ok: false; reason: "no_channel" | "no_token" | "not_sent" };

function invitationUrl(token: string): string {
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return `${base}/f/${token}`;
}

function whatsappBody(practiceName: string, url: string): string {
  return (
    `${practiceName}: înainte de consultație, vă rugăm să completați ` +
    `formularele necesare aici: ${url}\n\n` +
    "Linkul este personal — nu îl transmiteți mai departe."
  );
}

function emailBody(practiceName: string, url: string): string {
  return (
    `Bună ziua,\n\n${practiceName} vă roagă să completați câteva formulare ` +
    `înainte de consultație:\n${url}\n\n` +
    "Linkul este personal — nu îl transmiteți mai departe.\n" +
    "Dacă nu apucați, le puteți completa și la cabinet, înainte de consultație.\n"
  );
}

/**
 * Send one invitation on every channel it has an address for.
 *
 * Partial success counts: a patient reachable by WhatsApp but whose email
 * bounces has still been invited. `channels` records what ACTUALLY delivered,
 * not what was configured — the 0069 CHECK constraints treat the column as
 * evidence of delivery, and stamping an aspirational channel would make
 * `sent_at IS NOT NULL` mean "we tried" instead of "it went".
 */
export async function sendInvitation(input: {
  practiceId: string;
  invitationId: string;
  /** Injectable for tests; defaults to the real transports. */
  transports?: {
    whatsapp?: typeof sendPracticeWhatsApp;
    email?: typeof sendViaResend;
  };
}): Promise<DispatchOutcome> {
  const whatsapp = input.transports?.whatsapp ?? sendPracticeWhatsApp;
  const email = input.transports?.email ?? sendViaResend;

  const [row] = await runWithAuditedSystemContext(
    input.practiceId,
    {
      action: "invitation.read",
      resourceTable: "tier2.patient_invitation",
      resourceId: input.invitationId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select phone, email, channels, expires_at
        from tier2.patient_invitation
        where id = ${input.invitationId}
          and status in ('sent', 'opened')
          and expires_at > now()
        limit 1
      `)) as unknown as {
        phone: string | null;
        email: string | null;
        channels: string[];
        expires_at: string;
      }[],
  );
  if (!row) return { ok: false, reason: "no_channel" };
  if (!row.phone && !row.email) return { ok: false, reason: "no_channel" };

  const token = await issueLinkToken(input.practiceId, input.invitationId);
  if (!token) return { ok: false, reason: "no_token" };
  const url = invitationUrl(token);

  const [practice] = await db1
    .select({ name: practices.name, settings: practices.settings })
    .from(practices)
    .where(eq(practices.id, input.practiceId))
    .limit(1);
  const practiceName = practice?.name ?? "Cabinetul dumneavoastră";

  // The practice's channel choice (FormDispatchCard) is honored here: only
  // channels named by at least one ENABLED kind are attempted. Before this,
  // the setting was stored and validated but never read — the card promised
  // control it did not deliver.
  const dispatchSettings = dispatchSettingsFrom(practice?.settings);
  const allowedChannels = new Set(
    Object.values(dispatchSettings.kinds)
      .filter((k) => k.enabled)
      .flatMap((k) => k.channels),
  );

  const delivered: string[] = [];

  // WhatsApp needs a REGISTERED sender — outboundSenderFor returns null rather
  // than falling back to the voice number, which Twilio rejects with 63007.
  if (row.phone && allowedChannels.has("whatsapp")) {
    const sender = await outboundSenderFor(input.practiceId);
    if (sender) {
      try {
        const sent = await whatsapp({
          practiceId: input.practiceId,
          fromNumber: sender,
          patientPhone: row.phone,
          body: whatsappBody(practiceName, url),
          // Approved-template path (spec §15.2): 1 practice name, 2 link.
          template: {
            name: "form_invitation",
            variables: { "1": practiceName, "2": url },
          },
        });
        if (sent) delivered.push("whatsapp");
      } catch (err) {
        console.error(
          `[invitation] whatsapp send failed for ${input.invitationId}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  if (row.email && allowedChannels.has("email")) {
    try {
      const sent = await email({
        to: row.email,
        subject: `${practiceName} — formulare înainte de consultație`,
        text: emailBody(practiceName, url),
      });
      if (sent) delivered.push("email");
    } catch (err) {
      console.error(
        `[invitation] email send failed for ${input.invitationId}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }

  if (delivered.length === 0) return { ok: false, reason: "not_sent" };

  await runWithAuditedSystemContext(
    input.practiceId,
    {
      action: "invitation.write",
      resourceTable: "tier2.patient_invitation",
      resourceId: input.invitationId,
    },
    (tx) =>
      tx.execute(sql`
        update tier2.patient_invitation
        set sent_at = now(),
            channels = ${sql.raw(
              `ARRAY[${delivered.map((c) => `'${c}'`).join(",")}]::text[]`,
            )},
            resent_count = case when sent_at is null then resent_count else resent_count + 1 end,
            updated_at = now()
        where id = ${input.invitationId}
      `),
  );

  return { ok: true, channels: delivered };
}

/**
 * A fresh link for an appointment that still has outstanding forms, or null.
 *
 * Used by the T-24h reminder to nudge with the invitation instead of the legacy
 * appointment-scoped intake token. Returns null when nothing is outstanding, so
 * the reminder simply omits the line.
 *
 * ⚠️ THIS ROTATES THE SECRET (issueLinkToken), so the previously messaged link
 * stops working. Accepted: the reminder carries the new one, the window in
 * which a patient is mid-form is small, and the failure is a visible message
 * telling them to use the latest link — not a silent wrong answer. The
 * alternative would be storing the token reversibly, which is what hashing it
 * exists to prevent.
 */
export async function pendingInvitationUrl(
  practiceId: string,
  appointmentId: string,
): Promise<string | null> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "invitation.read", resourceTable: "tier2.patient_invitation" },
    async (tx) =>
      (await tx.execute(sql`
        select i.id
        from tier2.patient_invitation i
        where i.appointment_ref = ${appointmentId}
          and i.status in ('sent', 'opened')
          and i.expires_at > now()
          and exists (
            select 1 from tier2.form_assignment a
            where a.patient_id = i.patient_id
              and a.practice_id = i.practice_id
              and a.status in ('pending', 'in_progress')
              and not a.in_office_only
          )
        limit 1
      `)) as unknown as { id: string }[],
  );
  if (rows.length === 0) return null;
  const token = await issueLinkToken(practiceId, rows[0].id);
  return token ? invitationUrl(token) : null;
}
