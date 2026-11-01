import "server-only";

import { auth } from "@clerk/nextjs/server";
import { after } from "next/server";
import { eq } from "drizzle-orm";

import {
  attachVerifiedUploads,
  prepareUploads,
  signedAttachmentUrls,
  verifyPendingUploads,
} from "@/features/support/server/attachments";
import { notifyTeamOfSupport } from "@/features/support/server/notify";
import { relayCall } from "@/features/support/server/relayClient";
import { cabinetSender } from "@/features/support/server/sender";
import {
  createTicket,
  getThreadFor,
  listTicketsFor,
  markReadBySender,
  replyAsSender,
  type SupportSender,
  type TicketMeta,
} from "@/features/support/server/tickets";
import type { NewTicket, SupportCategory, SupportThread, SupportTicketSummary } from "@/features/support/support";
import { db1 } from "@/lib/db/tier1/client";
import { practices, supportTickets } from "@/lib/db/tier1/schema";
import { isDemo } from "@/lib/demo/mode";

// Suport as the person writing it sees it (#224, #228). The cabinet's
// screens and actions talk to a SupportViewer and never ask where the
// sesizări live:
//   - localViewer: production's database, for a real cabinet admin, and for
//     a demo visitor once production's relay route has decided who they are;
//   - relayViewer: the demo deployment, which keeps no sesizări (its database
//     is wiped nightly) and forwards every call to production's relay.

export type SupportUploads = { ok: true; uploads: { path: string; signedUrl: string }[] } | { ok: false; message: string };
export type SupportCreated = { ok: true; id: string; number: number } | { ok: false; message: string };
export type SupportDone = { ok: true } | { ok: false; message: string };
export type SupportThreadView = { thread: SupportThread; attachmentUrls: Record<string, string> };

export type SupportViewer = {
  list(): Promise<SupportTicketSummary[]>;
  thread(id: string): Promise<SupportThreadView | null>;
  prepareUploads(files: { mime: string; size: number }[]): Promise<SupportUploads>;
  create(input: NewTicket, attachments: string[], meta: TicketMeta): Promise<SupportCreated>;
  reply(id: string, body: string): Promise<SupportDone>;
  markRead(id: string): Promise<void>;
};

// After the response when there is one; otherwise (a test, a script) just in
// the background. A failed notification is logged, never undoes the write.
function later(task: () => Promise<void>) {
  const run = () => task().catch((err) => console.error("[support] notification failed:", err instanceof Error ? err.message : err));
  try {
    after(run);
  } catch {
    void run();
  }
}

function tellTheTeam(sender: SupportSender, ticketId: string, kind: "new" | "message") {
  later(async () => {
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
      category: t.category as SupportCategory,
      origin: t.practiceName ?? sender.name,
      demo: sender.source === "demo",
    });
  });
}

export function localViewer(sender: SupportSender): SupportViewer {
  return {
    list: () => listTicketsFor(sender),
    async thread(id) {
      const thread = await getThreadFor(sender, id);
      if (!thread) return null;
      return { thread, attachmentUrls: await signedAttachmentUrls(thread.messages.flatMap((m) => m.attachments)) };
    },
    prepareUploads: (files) => prepareUploads(sender.clerkUserId, files),
    async create(input, attachments, meta) {
      const verified = await verifyPendingUploads(sender.clerkUserId, attachments);
      if (!verified.ok) return verified;
      const created = await createTicket(sender, input, meta);
      if (!created.ok) return created;
      await attachVerifiedUploads(created.id, created.messageId, verified.files);
      tellTheTeam(sender, created.id, "new");
      return { ok: true, id: created.id, number: created.number };
    },
    async reply(id, body) {
      const result = await replyAsSender(sender, id, body);
      if (result.ok) tellTheTeam(sender, id, "message");
      return result;
    },
    markRead: (id) => markReadBySender(sender, id),
  };
}

export type RelayIdentity = { clerkUserId: string; orgId: string | null };

export function relayViewer(identity: RelayIdentity): SupportViewer {
  return {
    list: async () => (await relayCall<SupportTicketSummary[]>(identity, { op: "list" })) ?? [],
    thread: async (id) => relayCall<SupportThreadView | null>(identity, { op: "thread", id }),
    prepareUploads: async (files) =>
      (await relayCall<SupportUploads>(identity, { op: "prepareUploads", files })) ?? { ok: false, message: UNAVAILABLE },
    create: async (input, attachments, meta) =>
      (await relayCall<SupportCreated>(identity, { op: "create", input, attachments, meta })) ?? { ok: false, message: UNAVAILABLE },
    reply: async (id, body) => (await relayCall<SupportDone>(identity, { op: "reply", id, body })) ?? { ok: false, message: UNAVAILABLE },
    markRead: async (id) => {
      await relayCall(identity, { op: "markRead", id });
    },
  };
}

const UNAVAILABLE = "Suportul nu răspunde acum. Încercați din nou peste câteva minute.";

/** The signed-in person's Suport, or null when they may not open it. */
export async function supportViewer(): Promise<SupportViewer | null> {
  if (isDemo()) {
    const { userId, orgId } = await auth({ treatPendingAsSignedOut: false });
    return userId ? relayViewer({ clerkUserId: userId, orgId: orgId ?? null }) : null;
  }
  const sender = await cabinetSender();
  return sender ? localViewer(sender) : null;
}
