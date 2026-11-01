"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";

import { parseNewTicket, parseReply, type NewTicketField } from "@/features/support/support";
import { supportViewer, type SupportUploads } from "@/features/support/server/viewer";

// Suport in the cabinet (#224), for the signed-in person: a real cabinet's
// admin, or any demo visitor (#228). Who may write and where the sesizări
// live is the viewer's business (viewer.ts); these only validate and refresh.

const ticketId = z.uuid();
const REFUSED = "Doar administratorii cabinetului trimit sesizări.";

/** Signed upload URLs for a new sesizare's screenshots (#226). */
export async function prepareSupportUploads(input: { files: { mime: string; size: number }[] }): Promise<SupportUploads> {
  const viewer = await supportViewer();
  if (!viewer) return { ok: false, message: REFUSED };
  const files = Array.isArray(input.files)
    ? input.files.map((f) => ({ mime: String(f?.mime ?? ""), size: Number(f?.size ?? 0) }))
    : [];
  return viewer.prepareUploads(files);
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
  const viewer = await supportViewer();
  if (!viewer) return { ok: false, message: REFUSED };
  const paths = Array.isArray(input.attachments) ? input.attachments.filter((p): p is string => typeof p === "string") : [];
  const h = await headers();
  const created = await viewer.create(parsed.value, paths, {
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
  const viewer = await supportViewer();
  if (!viewer) return { ok: false, message: REFUSED };
  const result = await viewer.reply(id.data, body);
  if (result.ok) revalidatePath("/support", "layout");
  return result;
}

export async function markSupportTicketRead(input: { id: string }): Promise<void> {
  const id = ticketId.safeParse(input.id);
  if (!id.success) return;
  const viewer = await supportViewer();
  if (!viewer) return;
  await viewer.markRead(id.data);
  revalidatePath("/support", "layout");
}
