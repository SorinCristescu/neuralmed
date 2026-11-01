"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { parseNewTicket, parseReply, type NewTicketField } from "@/features/support/support";
import { cabinetSender } from "@/features/support/server/sender";
import { createTicket, markReadBySender, replyAsSender } from "@/features/support/server/tickets";

// Suport in the cabinet (#224), for the signed-in admin. Who may write is
// decided in cabinetSender (canOpen "support"); which sesizări they reach, in
// tickets.ts. The demo gets its own branch with the relay (#228).

const ticketId = z.uuid();
const REFUSED = "Doar administratorii cabinetului trimit sesizări.";

export async function createSupportTicket(input: {
  category: string;
  subject: string;
  body: string;
  pagePath: string | null;
}): Promise<{ ok: true; id: string; number: number } | { ok: false; message: string; field?: NewTicketField }> {
  const parsed = parseNewTicket(input);
  if (!parsed.ok) return { ok: false, message: parsed.message, field: parsed.field };
  const sender = await cabinetSender();
  if (!sender) return { ok: false, message: REFUSED };
  const h = await headers();
  const created = await createTicket(sender, parsed.value, {
    userAgent: h.get("user-agent"),
    appVersion: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 12) ?? null,
  });
  if (created.ok) revalidatePath("/support", "layout");
  return created;
}

export async function replyToSupportTicket(input: { id: string; body: string }): Promise<{ ok: true } | { ok: false; message: string }> {
  const id = ticketId.safeParse(input.id);
  const body = parseReply(input.body);
  if (!id.success || !body) return { ok: false, message: "Scrieți răspunsul." };
  const sender = await cabinetSender();
  if (!sender) return { ok: false, message: REFUSED };
  const result = await replyAsSender(sender, id.data, body);
  if (result.ok) revalidatePath("/support", "layout");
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
