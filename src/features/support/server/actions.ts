"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { after } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";

import { parseNewTicket, parseReply, type NewTicketField } from "@/features/support/support";
import { cabinetSender } from "@/features/support/server/sender";
import { attachVerifiedUploads, prepareUploads, verifyPendingUploads } from "@/features/support/server/attachments";
import { notifyTeamOfSupport } from "@/features/support/server/notify";
import { createTicket, markReadBySender, replyAsSender, type SupportSender } from "@/features/support/server/tickets";
import { db1 } from "@/lib/db/tier1/client";
import { practices, supportTickets } from "@/lib/db/tier1/schema";

// Suport in the cabinet (#224), for the signed-in admin. Who may write is
// decided in cabinetSender (canOpen "support"); which sesizări they reach, in
// tickets.ts. The demo gets its own branch with the relay (#228).

const ticketId = z.uuid();
const REFUSED = "Doar administratorii cabinetului trimit sesizări.";

// After the response: the team hears of it (#227). A failed send is logged,
// never shown to the cabinet, whose sesizare is already saved.
function tellTheTeam(sender: SupportSender, ticketId: string, kind: "new" | "message") {
  after(async () => {
    try {
      const [t] = await db1
        .select({ number: supportTickets.number, category: supportTickets.category, practiceName: practices.name })
        .from(supportTickets)
        .leftJoin(practices, eq(practices.id, supportTickets.practiceId))
        .where(eq(supportTickets.id, ticketId))
        .limit(1);
      if (!t) return;
      await notifyTeamOfSupport({
        id: ticketId,
        number: t.number,
        kind,
        category: t.category as Parameters<typeof notifyTeamOfSupport>[0]["category"],
        origin: t.practiceName ?? sender.name,
        demo: sender.source === "demo",
      });
    } catch (err) {
      console.error("[support] team notification failed:", err instanceof Error ? err.message : err);
    }
  });
}

/** Signed upload URLs for a new sesizare's screenshots (#226). */
export async function prepareSupportUploads(input: {
  files: { mime: string; size: number }[];
}): Promise<{ ok: true; uploads: { path: string; signedUrl: string }[] } | { ok: false; message: string }> {
  const sender = await cabinetSender();
  if (!sender) return { ok: false, message: REFUSED };
  return prepareUploads(sender.clerkUserId, Array.isArray(input.files) ? input.files : []);
}

export async function createSupportTicket(input: {
  category: string;
  subject: string;
  body: string;
  pagePath: string | null;
  /** Paths from prepareSupportUploads, already uploaded. */
  attachments?: string[];
}): Promise<{ ok: true; id: string; number: number } | { ok: false; message: string; field?: NewTicketField }> {
  const parsed = parseNewTicket(input);
  if (!parsed.ok) return { ok: false, message: parsed.message, field: parsed.field };
  const sender = await cabinetSender();
  if (!sender) return { ok: false, message: REFUSED };
  const paths = Array.isArray(input.attachments) ? input.attachments.filter((p): p is string => typeof p === "string") : [];
  const verified = await verifyPendingUploads(sender.clerkUserId, paths);
  if (!verified.ok) return { ok: false, message: verified.message };
  const h = await headers();
  const created = await createTicket(sender, parsed.value, {
    userAgent: h.get("user-agent"),
    appVersion: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? null,
  });
  if (created.ok) {
    await attachVerifiedUploads(created.id, created.messageId, verified.files);
    revalidatePath("/support", "layout");
    tellTheTeam(sender, created.id, "new");
  }
  return created;
}

export async function replyToSupportTicket(input: { id: string; body: string }): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = ticketId.safeParse(input.id);
  const body = parseReply(input.body);
  if (!id.success || !body) return { ok: false, message: "Scrieți răspunsul." };
  const sender = await cabinetSender();
  if (!sender) return { ok: false, message: REFUSED };
  const result = await replyAsSender(sender, id.data, body);
  if (result.ok) {
    revalidatePath("/support", "layout");
    tellTheTeam(sender, id.data, "message");
  }
  return result;
}

export async function markSupportTicketRead(input: { id: string }): Promise<void> {
  const id = ticketId.safeParse(input.id);
  if (!id.success) return;
  const sender = await cabinetSender();
  if (!sender) return;
  await markReadBySender(sender, id.data);
  revalidatePath("/support", "layout");
}
