"use server";

import { currentUser } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { githubIssueFor } from "@/features/support/github-issue";
import { createGithubIssue } from "@/features/support/server/github";
import { emailReplyToSender } from "@/features/support/server/notify";
import {
  getTicketForPlatform,
  markReadByPlatform,
  recordGithubIssue,
  replyAsPlatform,
  setTicketStatus,
} from "@/features/support/server/platform";
import { SUPPORT_STATUSES, parseReply } from "@/features/support/support";
import { requirePlatformCap } from "@/lib/auth/platform-context";

// Platformă › Suport (#225). Every action checks the «support» capability
// first (superAdmin + Vânzări).

const ticketId = z.uuid();

function appUrl(): string {
  return (process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000").replace(/\/$/, "");
}

function refresh(id: string) {
  revalidatePath("/platform/support", "layout");
  revalidatePath(`/platform/support/${id}`);
}

export async function replyToTicketAsPlatform(input: { id: string; body: string }): Promise<{ ok: true } | { ok: false; message: string }> {
  const ctx = await requirePlatformCap("support");
  const id = ticketId.safeParse(input.id);
  const body = parseReply(input.body);
  if (!id.success || !body) return { ok: false, message: "Scrieți răspunsul." };
  const user = await currentUser();
  const name = user?.fullName || user?.primaryEmailAddress?.emailAddress || "Echipa NeuralMed";
  const result = await replyAsPlatform({ clerkUserId: ctx.clerkUserId, name }, id.data, body);
  if (!result.ok) return result;
  refresh(id.data);
  // The reply, with its text and the sesizare's number, by e-mail too (#227).
  const ticket = id.data;
  after(async () => {
    try {
      await emailReplyToSender({ id: ticket, reply: body, ...result });
    } catch (err) {
      console.error("[support] reply e-mail failed:", err instanceof Error ? err.message : err);
    }
  });
  return { ok: true };
}

const statusSchema = z.enum(SUPPORT_STATUSES);

export async function setTicketStatusAction(input: { id: string; status: string }): Promise<{ ok: boolean }> {
  await requirePlatformCap("support");
  const id = ticketId.safeParse(input.id);
  const status = statusSchema.safeParse(input.status);
  if (!id.success || !status.success) return { ok: false };
  await setTicketStatus(id.data, status.data);
  refresh(id.data);
  return { ok: true };
}

export async function markTicketReadByPlatform(input: { id: string }): Promise<void> {
  await requirePlatformCap("support");
  const id = ticketId.safeParse(input.id);
  if (!id.success) return;
  await markReadByPlatform(id.data);
  revalidatePath("/platform/support", "layout");
}

/** «Creează issue în GitHub»: one issue per sesizare, linked back to it. */
export async function createGithubIssueForTicket(input: {
  id: string;
}): Promise<{ ok: true; number: number; url: string } | { ok: false; message: string }> {
  await requirePlatformCap("support");
  const id = ticketId.safeParse(input.id);
  if (!id.success) return { ok: false, message: "Sesizarea nu există." };
  const t = await getTicketForPlatform(id.data);
  if (!t) return { ok: false, message: "Sesizarea nu există." };
  if (t.githubIssue) return { ok: true, ...t.githubIssue };
  const origin =
    t.source === "cabinet"
      ? (t.practiceName ?? "Cabinet")
      : t.prospect
        ? `${t.prospect.contactName} (${t.prospect.practiceName})`
        : t.senderName;
  const created = await createGithubIssue(
    githubIssueFor({
      number: t.number,
      category: t.category,
      subject: t.subject,
      source: t.source,
      demoKind: t.demoKind,
      origin,
      pagePath: t.pagePath,
      appVersion: t.appVersion,
      description: t.messages[0]?.body ?? "",
      platformUrl: `${appUrl()}/platform/support/${t.id}`,
    }),
  );
  if (!created.ok) return created;
  // Two staff pressing at once: the first issue stays, and the reply says which.
  if (!(await recordGithubIssue(t.id, { number: created.number, url: created.url }))) {
    const again = await getTicketForPlatform(t.id);
    if (again?.githubIssue) return { ok: true, ...again.githubIssue };
  }
  refresh(t.id);
  return created;
}
