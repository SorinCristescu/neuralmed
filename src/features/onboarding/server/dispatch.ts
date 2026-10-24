import "server-only";

import { childToName, readMessageSubject } from "@/features/patients/server/messageSubject";

import { dispatchSettingsFrom } from "@/features/onboarding/dispatch-settings";

import { sql } from "drizzle-orm";

import { sendPatientEmail, type PatientEmailSender } from "@/features/notifications/server/patient-email";
import { DEMO_MAIL_DAILY_CAP, DEMO_RESERVED_DOMAINS_SQL } from "@/lib/demo/mail";
import { isDemo } from "@/lib/demo/mode";
import { mintAccessKey, revokeAccessKey } from "@/features/onboarding/server/access-keys";
import { sendPracticeWhatsApp } from "@/features/reception/server/messages";
import { outboundSenderFor } from "@/features/reception/server/telephony";
import { runWithAuditedSystemContext } from "@/lib/db/session";
import { db1 } from "@/lib/db/tier1/client";
import { appointments, formTemplates, practices } from "@/lib/db/tier1/schema";
import { eq, inArray } from "drizzle-orm";
import QRCode from "qrcode";

import { FORM_QR_CID, formInvitationEmail, type InvitationForm } from "@/features/onboarding/email";
import { revokeFormsForCancelled } from "@/features/onboarding/server/appointment-forms";
import { MAX_SEND_ATTEMPTS, type SendError } from "@/features/onboarding/send-attempts";

// Delivering the invitation — the half 0069 never had.
//
// ⚠️ THE MESSAGE CARRIES NO CLINICAL CONTENT: never the reason a form is owed,
// a diagnosis or an answer. The WhatsApp line stays minimal ("your practice
// needs a few things, here is the link"): a lock-screen preview is read by
// whoever holds the phone. The e-mail (formInvitationEmail, approved
// 2026-10-22) names the forms (consent titles, "chestionar de
// pre-consultație") and the appointment time, which are not medical data,
// and carries the QR code the cabinet's tablet scans. The forms themselves
// are behind the token.
//
// ⚠️ THE KEY IS MINTED HERE, at the moment of sending, and stored hashed, so
// the plaintext exists only when it is generated: there is no "look up the
// link later". Each send adds a key (0102); earlier messages keep working
// until the invitation expires or is revoked (a cancellation revokes it).

export type DispatchOutcome =
  | { ok: true; channels: string[] }
  | { ok: false; reason: "no_channel" | "no_token" | "not_sent" | "cancelled" };

/**
 * Keep the outcome of an attempt at the FIRST message (0116): the count, when,
 * and why it failed; the third failure marks the invitation failed. A
 * delivered message clears the error and the mark. An invitation that already
 * reached the patient is left as it is: a failed resend of a link that went
 * out is reported to whoever pressed the button, not recorded as a failure.
 */
async function recordFailedAttempt(practiceId: string, invitationId: string, error: SendError) {
  await runWithAuditedSystemContext(
    practiceId,
    { action: "invitation.write", resourceTable: "tier2.patient_invitation", resourceId: invitationId },
    (tx) =>
      tx.execute(sql`
        update tier2.patient_invitation
        set send_attempts = send_attempts + 1,
            last_send_error = ${error},
            last_send_attempt_at = now(),
            send_failed_at = case
              when send_attempts + 1 >= ${MAX_SEND_ATTEMPTS} then coalesce(send_failed_at, now())
              else send_failed_at
            end,
            updated_at = now()
        where id = ${invitationId}
          and sent_at is null
      `),
  );
}

function invitationUrl(token: string): string {
  const base = (process.env.APP_URL ?? "").replace(/\/$/, "");
  return `${base}/f/${token}`;
}

function whatsappBody(practiceName: string, url: string, forChild?: string | null): string {
  return (
    `${practiceName}: înainte de consultație, vă rugăm să completați ` +
    `formularele${forChild ? ` pentru ${forChild}` : " necesare"} aici: ${url}\n\n` +
    "Linkul este personal — nu îl transmiteți mai departe."
  );
}

// What the e-mail lists for each form, by the starter it was forked from.
const FORM_LINES: Record<string, InvitationForm> = {
  consent_gdpr_contact: {
    title: "Consimțământ contact",
    about: "cum vă putem contacta pentru programări și reamintiri",
  },
  consent_gdpr_health_data: {
    title: "Consimțământ prelucrare date",
    about: "acordul pentru prelucrarea datelor de sănătate, cerut de lege",
  },
  consent_audio_recording: { title: "Consimțământul pentru înregistrarea audio a consultației" },
};
const INTAKE_LINE: InvitationForm = {
  title: "Chestionar de pre-consultație",
  about: "câteva întrebări despre dumneavoastră, înainte de consultație",
};

/**
 * What the e-mail says about an invitation: the forms its appointment still
 * owes (consents first, the ones signed only at the cabinet apart), the
 * patient's name and the appointment time. Titles come from FORM_LINES, not
 * from the template, so nothing a cabinet typed into a form title reaches
 * the inbox.
 */
async function invitationContent(practiceId: string, invitationId: string) {
  const rows = (await runWithAuditedSystemContext(
    practiceId,
    { action: "invitation.read", resourceTable: "tier2.form_assignment", resourceId: invitationId },
    (tx) =>
      tx.execute(sql`
        select a.form_template_ref, a.in_office_only, a.is_consent, i.appointment_ref, p.full_name, i.patient_id
        from tier2.patient_invitation i
        join tier2.patients p on p.id = i.patient_id
        left join tier2.form_assignment a
          on a.patient_id = i.patient_id
         and a.practice_id = i.practice_id
         and a.appointment_ref = i.appointment_ref
         and a.status in ('pending', 'in_progress')
        where i.id = ${invitationId}
        order by a.is_consent desc, a.assigned_at
      `),
  )) as unknown as {
    form_template_ref: string | null;
    in_office_only: boolean | null;
    is_consent: boolean | null;
    appointment_ref: string | null;
    full_name: string | null;
    patient_id: string;
  }[];
  const head = rows[0];
  // A minor (spec #1, D10): the e-mail greets the Aparținător and names the child.
  const subject = head
    ? await readMessageSubject(practiceId, head.patient_id).catch((err: unknown) => {
        console.error("[invitation] reading the patient for the greeting failed:", err instanceof Error ? err.message : err);
        return null;
      })
    : null;
  const templateIds = [...new Set(rows.map((r) => r.form_template_ref).filter((x): x is string => !!x))];
  const templates = templateIds.length
    ? await db1
        .select({ id: formTemplates.id, kind: formTemplates.kind, key: formTemplates.sourceStarterKey })
        .from(formTemplates)
        .where(inArray(formTemplates.id, templateIds))
    : [];
  const byId = new Map(templates.map((t) => [t.id, t]));
  const forms: InvitationForm[] = [];
  const inOffice: InvitationForm[] = [];
  const seen = new Set<string>();
  for (const r of rows) {
    if (!r.form_template_ref || seen.has(r.form_template_ref)) continue;
    seen.add(r.form_template_ref);
    const t = byId.get(r.form_template_ref);
    const line =
      (t?.key && FORM_LINES[t.key]) ||
      (t?.kind === "previsit_intake" ? INTAKE_LINE : { title: r.is_consent ? "Consimțământ" : "Formular" });
    (r.in_office_only ? inOffice : forms).push(line);
  }
  // Two forms forked from the same intake show once.
  const unique = forms.filter((f, i) => forms.findIndex((g) => g.title === f.title) === i);
  let appointmentAt: Date | null = null;
  if (head?.appointment_ref) {
    const [appt] = await db1
      .select({ startsAt: appointments.startsAt })
      .from(appointments)
      .where(eq(appointments.id, head.appointment_ref))
      .limit(1);
    appointmentAt = appt?.startsAt ?? null;
  }
  return {
    forms: unique,
    inOffice,
    patientName: subject ? subject.guardianName : (head?.full_name ?? null),
    forChild: subject?.child ?? null,
    appointmentAt,
  };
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
    email?: PatientEmailSender;
  };
}): Promise<DispatchOutcome> {
  const whatsapp = input.transports?.whatsapp ?? sendPracticeWhatsApp;
  const email = input.transports?.email ?? sendPatientEmail;

  const [row] = await runWithAuditedSystemContext(
    input.practiceId,
    {
      action: "invitation.read",
      resourceTable: "tier2.patient_invitation",
      resourceId: input.invitationId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select phone, email, channels, expires_at, appointment_ref, patient_id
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
        appointment_ref: string | null;
        patient_id: string;
      }[],
  );
  if (!row) return { ok: false, reason: "no_channel" };
  // A minor (spec #1, D10): the Aparținător fills the forms, so the message names the child.
  const forChild = await childToName(input.practiceId, row.patient_id);
  // Belt and braces: a cancellation revokes the link (appointment-forms.ts),
  // but one cancelled before that existed must not be invited either.
  if (row.appointment_ref) {
    const [appt] = await db1
      .select({ status: appointments.status })
      .from(appointments)
      .where(eq(appointments.id, row.appointment_ref))
      .limit(1);
    if (appt?.status === "cancelled") {
      await revokeFormsForCancelled(input.practiceId, row.appointment_ref);
      return { ok: false, reason: "cancelled" };
    }
  }
  const fail = async (reason: SendError): Promise<DispatchOutcome> => {
    await recordFailedAttempt(input.practiceId, input.invitationId, reason);
    return { ok: false, reason };
  };
  if (!row.phone && !row.email) return { ok: false, reason: "no_channel" };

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

  // WhatsApp needs a REGISTERED sender — outboundSenderFor returns null rather
  // than falling back to the voice number, which Twilio rejects with 63007.
  const sender =
    row.phone && allowedChannels.has("whatsapp") ? await outboundSenderFor(input.practiceId) : null;
  const tryEmail = Boolean(row.email && allowedChannels.has("email"));
  // Nothing to attempt: no key is made. It counts as a failed attempt, so
  // the job gives up after MAX_SEND_ATTEMPTS instead of asking forever.
  if (!sender && !tryEmail) return fail("no_channel");

  // A new key per send (0102): the patient's earlier messages keep working.
  const minted = await mintAccessKey({
    practiceId: input.practiceId,
    invitationId: input.invitationId,
    purpose: "message",
  });
  if (!minted) return fail("no_token");
  const url = invitationUrl(minted.key);

  const delivered: string[] = [];
  let capped = false;

  if (row.phone && sender) {
    try {
      const sent = await whatsapp({
        practiceId: input.practiceId,
        fromNumber: sender,
        patientPhone: row.phone,
        body: whatsappBody(practiceName, url, forChild),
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

  if (row.email && tryEmail) {
    const sent = await sendFormsEmail({
      practiceId: input.practiceId,
      invitationId: input.invitationId,
      practiceName,
      to: row.email,
      url,
      expiresAt: new Date(row.expires_at),
      variant: "invitation",
      email,
    });
    if (sent === "sent") delivered.push("email");
    capped = sent === "capped";
  }

  if (delivered.length === 0) {
    // The key reached nobody: closed, so it never opens anything.
    await revokeAccessKey(input.practiceId, minted.id);
    // The demo's daily e-mail cap is a deferral, not a failed send: no
    // attempt is kept, so a later job run sends it once the cap resets.
    if (capped) return { ok: false, reason: "not_sent" };
    return fail("not_sent");
  }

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
            -- The first message counts as an attempt (0116); a delivery
            -- clears the failure, even one the job had given up on.
            send_attempts = case when sent_at is null then send_attempts + 1 else send_attempts end,
            last_send_attempt_at = case when sent_at is null then now() else last_send_attempt_at end,
            last_send_error = null,
            send_failed_at = null,
            updated_at = now()
        where id = ${input.invitationId}
      `),
  );

  return { ok: true, channels: delivered };
}

/**
 * Demo only (plan Pas 7): at most DEMO_MAIL_DAILY_CAP forms e-mails per demo
 * cabinet per Bucharest day. Every send mints a message key just before it
 * (and a send that reached nobody revokes it), so today's live keys on
 * invitations with a real address count the sends, this one included.
 */
async function demoMailQuotaLeft(practiceId: string): Promise<boolean> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "invitation.read", resourceTable: "tier2.form_access_key" },
    async (tx) =>
      (await tx.execute(sql`
        select count(*)::int as n
        from tier2.form_access_key k
        join tier2.patient_invitation i on i.id = k.invitation_id
        where k.practice_id = ${practiceId}
          and k.purpose = 'message'
          and k.revoked_at is null
          and k.created_at >= (date_trunc('day', now() at time zone 'Europe/Bucharest') at time zone 'Europe/Bucharest')
          -- Only sends that could reach an inbox: the seed's reserved
          -- addresses never do (lib/demo/mail.ts, same rule).
          and i.email is not null
          and split_part(i.email, '@', 2) !~* ${DEMO_RESERVED_DOMAINS_SQL}
      `)) as unknown as { n: number }[],
  );
  return (rows[0]?.n ?? 0) <= DEMO_MAIL_DAILY_CAP;
}

/**
 * The branded forms e-mail with its QR (the same link, for the cabinet's
 * tablet to scan, plan Pas 6). Best-effort: "not_sent" when it did not
 * leave, "capped" when the demo's daily cap held it back.
 */
async function sendFormsEmail(input: {
  practiceId: string;
  invitationId: string;
  practiceName: string;
  to: string;
  url: string;
  expiresAt: Date;
  variant: "invitation" | "reminder";
  email: PatientEmailSender;
}): Promise<"sent" | "not_sent" | "capped"> {
  try {
    if (isDemo() && !(await demoMailQuotaLeft(input.practiceId))) {
      console.warn(`[invitation] demo cabinet ${input.practiceId}: daily e-mail cap reached`);
      return "capped";
    }
    const content = await invitationContent(input.practiceId, input.invitationId);
    const message = formInvitationEmail({
      practiceName: input.practiceName,
      patientName: content.patientName,
      forChild: content.forChild,
      forms: content.forms.length ? content.forms : [{ title: "Formularele cabinetului" }],
      inOffice: content.inOffice,
      link: input.url,
      appointmentAt: content.appointmentAt,
      expiresAt: input.expiresAt,
      qrSrc: `cid:${FORM_QR_CID}`,
      variant: input.variant,
      demo: isDemo(),
      assetBase: process.env.APP_URL,
    });
    const qr = await QRCode.toBuffer(input.url, { type: "png", margin: 1, width: 272, errorCorrectionLevel: "M" });
    const sent = await input.email({
      kind: input.variant === "invitation" ? "form_invitation" : "form_reminder",
      practiceId: input.practiceId,
      to: input.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
      attachments: [{ filename: "formulare-qr.png", content: qr, contentId: FORM_QR_CID }],
    });
    return sent ? "sent" : "not_sent";
  } catch (err) {
    console.error(
      `[invitation] ${input.variant} e-mail failed for ${input.invitationId}:`,
      err instanceof Error ? err.message : err,
    );
    return "not_sent";
  }
}

/**
 * T-24h: the forms are still not filled, and the patient gave an e-mail. The
 * reminder carries a NEW key, so the link they already have keeps working.
 * Only for an invitation that already went out (a first message is the
 * sender's job, not the reminder's) and only for forms that can be filled at
 * home. Best-effort, like every reminder.
 */
export async function sendFormsReminderEmail(
  practiceId: string,
  appointmentId: string,
  deps: { email?: PatientEmailSender } = {},
): Promise<boolean> {
  const rows = await runWithAuditedSystemContext(
    practiceId,
    { action: "invitation.read", resourceTable: "tier2.patient_invitation" },
    async (tx) =>
      (await tx.execute(sql`
        select i.id, i.email, i.expires_at
        from tier2.patient_invitation i
        where i.appointment_ref = ${appointmentId}
          and i.practice_id = ${practiceId}
          and i.status in ('sent', 'opened')
          and i.expires_at > now()
          and i.sent_at is not null
          and i.email is not null
          and exists (
            select 1 from tier2.form_assignment a
            where a.patient_id = i.patient_id
              and a.practice_id = i.practice_id
              and a.appointment_ref = i.appointment_ref
              and a.status in ('pending', 'in_progress')
              and not a.in_office_only
          )
        order by i.created_at desc
        limit 1
      `)) as unknown as { id: string; email: string; expires_at: string | Date }[],
  );
  const row = rows[0];
  if (!row) return false;

  const [practice] = await db1
    .select({ name: practices.name, settings: practices.settings })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  // The practice's channel choice holds for reminders too.
  const emailAllowed = Object.values(dispatchSettingsFrom(practice?.settings).kinds).some(
    (k) => k.enabled && k.channels.includes("email"),
  );
  if (!emailAllowed) return false;

  const minted = await mintAccessKey({ practiceId, invitationId: row.id, purpose: "message" });
  if (!minted) return false;
  const sent = await sendFormsEmail({
    practiceId,
    invitationId: row.id,
    practiceName: practice?.name ?? "Cabinetul dumneavoastră",
    to: row.email,
    url: invitationUrl(minted.key),
    expiresAt: new Date(row.expires_at),
    variant: "reminder",
    email: deps.email ?? sendPatientEmail,
  });
  return sent === "sent";
}

/**
 * A fresh link for an appointment that still has outstanding forms, or null.
 *
 * Used by the T-24h reminder to nudge with the invitation instead of the legacy
 * appointment-scoped intake token. Returns null when nothing is outstanding, so
 * the reminder simply omits the line.
 *
 * The reminder carries a NEW key (0102); the link the patient already has
 * keeps working, so a reminder never breaks a form they are halfway through.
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
  const minted = await mintAccessKey({ practiceId, invitationId: rows[0].id, purpose: "message" });
  return minted ? invitationUrl(minted.key) : null;
}
