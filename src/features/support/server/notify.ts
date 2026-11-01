import "server-only";

import { supportAlertEmail, supportReplyEmail } from "@/features/support/email";
import type { SupportCategory } from "@/features/support/support";
import { formatTicketNumber } from "@/features/support/support";
import { sendViaResend, type EmailSender } from "@/features/notifications/server/email";
import { notifyPlatformStaff } from "@/features/platform/server/staffNotify";
import { demoAppUrl } from "@/lib/demo/access";

// Suport notifications (#227), all sent by production. Callers fire them
// after the write and never let a failed send undo it.

function appUrl(): string {
  return (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

type TeamPush = (payload: { title: string; body: string; url: string; tag?: string }) => Promise<unknown>;

/** A sesizare arrived, or a cabinet wrote again: push to the staff, e-mail the alert address when set. */
export async function notifyTeamOfSupport(
  t: { id: string; number: number; kind: "new" | "message"; category: SupportCategory; origin: string; demo: boolean },
  deps: { push?: TeamPush; email?: EmailSender } = {},
): Promise<void> {
  const push = deps.push ?? notifyPlatformStaff;
  const email = deps.email ?? sendViaResend;
  const number = formatTicketNumber(t.number);
  const origin = `${t.demo ? "Demo: " : ""}${t.origin}`;
  await push({
    title: "Suport",
    body: t.kind === "new" ? `Sesizare nouă ${number} · ${origin}` : `Mesaj nou la ${number} · ${origin}`,
    url: `/platform/support/${t.id}`,
    tag: `support-${t.id}`,
  });
  const to = process.env.SUPPORT_ALERT_EMAIL?.trim();
  if (!to) return;
  const message = supportAlertEmail({
    number: t.number,
    kind: t.kind,
    category: t.category,
    origin: t.origin,
    demo: t.demo,
    link: `${appUrl()}/platform/support/${t.id}`,
    assetBase: appUrl(),
  });
  await email({ to, ...message });
}

/** The team answered: the reply, with its text, to the sender (or the cabinet's address). */
export async function emailReplyToSender(
  t: {
    id: string;
    number: number;
    source: "cabinet" | "demo";
    senderName: string;
    senderEmail: string | null;
    practiceEmail: string | null;
    reply: string;
  },
  email: EmailSender = sendViaResend,
): Promise<boolean> {
  const to = t.senderEmail ?? t.practiceEmail;
  if (!to) return false;
  const base = t.source === "demo" ? (demoAppUrl() ?? appUrl()) : appUrl();
  const message = supportReplyEmail({
    number: t.number,
    senderName: t.senderName,
    reply: t.reply,
    link: `${base}/support/${t.id}`,
    assetBase: appUrl(),
  });
  return email({ to, ...message });
}
