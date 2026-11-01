import "server-only";

import { and, asc, desc, eq, sql, type SQL } from "drizzle-orm";

import {
  type NewTicket,
  type SupportCategory,
  type SupportStatus,
  type SupportThread,
  type SupportTicketSummary,
} from "@/features/support/support";
import { attachmentsByMessage } from "@/features/support/server/attachments";
import { db1 } from "@/lib/db/tier1/client";
import { supportMessages, supportTickets } from "@/lib/db/tier1/schema";

// Suport (docs/plans/suport-cabinete.md, #224), the sender's side: a cabinet
// admin, or a demo visitor (through the relay, #228). Tier1 has no RLS, so the
// scope lives here: a cabinet sees its own practice's sesizări, a demo visitor
// only the ones they sent. Every read and write goes through senderScope.

export type SupportSender =
  | {
      source: "cabinet";
      practiceId: string;
      memberId: string;
      clerkUserId: string;
      name: string;
      email: string | null;
    }
  | {
      source: "demo";
      demoKind: "prospect" | "staff" | "org";
      clerkUserId: string;
      demoAccessId?: string | null;
      /** A real cabinet member trying the demo: their production cabinet. */
      practiceId?: string | null;
      name: string;
      email: string | null;
    };

const PLATFORM_NAME = "Echipa NeuralMed";

export type TicketMeta = { userAgent: string | null; appVersion: string | null };

function senderScope(sender: SupportSender): SQL {
  return sender.source === "cabinet"
    ? and(eq(supportTickets.source, "cabinet"), eq(supportTickets.practiceId, sender.practiceId))!
    : and(eq(supportTickets.source, "demo"), eq(supportTickets.clerkUserId, sender.clerkUserId))!;
}

// A reply from the platform the sender has not read yet. The outer table is
// named in full: interpolated, Drizzle writes a bare "id", which inside the
// subquery would mean the message's own id.
const unreadBySender = sql<boolean>`exists (
  select 1 from tier1.support_messages m
  where m.ticket_id = "support_tickets"."id"
    and m.author = 'platform'
    and m.created_at > coalesce("support_tickets"."cabinet_read_at", '-infinity'::timestamptz)
)`;

const summaryColumns = {
  id: supportTickets.id,
  number: supportTickets.number,
  category: supportTickets.category,
  subject: supportTickets.subject,
  status: supportTickets.status,
  lastMessageAt: supportTickets.lastMessageAt,
  unread: unreadBySender,
};

type SummaryRow = {
  id: string;
  number: number;
  category: string;
  subject: string;
  status: string;
  lastMessageAt: Date;
  unread: boolean;
};

function toSummary(r: SummaryRow): SupportTicketSummary {
  return {
    id: r.id,
    number: r.number,
    category: r.category as SupportCategory,
    subject: r.subject,
    status: r.status as SupportStatus,
    lastMessageAt: r.lastMessageAt.toISOString(),
    unread: r.unread === true,
  };
}

export async function createTicket(
  sender: SupportSender,
  input: NewTicket,
  meta: TicketMeta,
): Promise<{ ok: true; id: string; number: number; messageId: string } | { ok: false; message: string }> {
  const now = new Date();
  return db1.transaction(async (tx) => {
    const [ticket] = await tx
      .insert(supportTickets)
      .values({
        source: sender.source,
        category: input.category,
        subject: input.subject,
        practiceId: sender.practiceId ?? null,
        memberId: sender.source === "cabinet" ? sender.memberId : null,
        clerkUserId: sender.clerkUserId,
        senderName: sender.name.slice(0, 160),
        senderEmail: sender.email?.slice(0, 255) ?? null,
        demoKind: sender.source === "demo" ? sender.demoKind : null,
        demoAccessId: sender.source === "demo" ? (sender.demoAccessId ?? null) : null,
        pagePath: input.pagePath,
        userAgent: meta.userAgent?.slice(0, 400) ?? null,
        appVersion: meta.appVersion?.slice(0, 64) ?? null,
        lastMessageAt: now,
        cabinetReadAt: now,
      })
      .returning({ id: supportTickets.id, number: supportTickets.number });
    const [message] = await tx
      .insert(supportMessages)
      .values({
        ticketId: ticket.id,
        author: "cabinet",
        authorClerkUserId: sender.clerkUserId,
        authorName: sender.name.slice(0, 160),
        body: input.body,
        createdAt: now,
      })
      .returning({ id: supportMessages.id });
    return { ok: true as const, id: ticket.id, number: ticket.number, messageId: message.id };
  });
}

/** The sender's sesizări, the latest activity first. */
export async function listTicketsFor(sender: SupportSender): Promise<SupportTicketSummary[]> {
  const rows = await db1
    .select(summaryColumns)
    .from(supportTickets)
    .where(senderScope(sender))
    .orderBy(desc(supportTickets.lastMessageAt))
    .limit(200);
  return rows.map(toSummary);
}

export async function getThreadFor(sender: SupportSender, id: string): Promise<SupportThread | null> {
  const [row] = await db1
    .select({ ...summaryColumns, pagePath: supportTickets.pagePath, createdAt: supportTickets.createdAt })
    .from(supportTickets)
    .where(and(eq(supportTickets.id, id), senderScope(sender)))
    .limit(1);
  if (!row) return null;
  const messages = await db1
    .select()
    .from(supportMessages)
    .where(eq(supportMessages.ticketId, id))
    .orderBy(asc(supportMessages.createdAt));
  const attachments = await attachmentsByMessage(messages.map((m) => m.id));
  return {
    ...toSummary(row),
    pagePath: row.pagePath,
    createdAt: row.createdAt.toISOString(),
    messages: messages.map((m) => ({
      id: m.id,
      author: m.author as "cabinet" | "platform",
      // The cabinet hears from the team, not from one staff member.
      authorName: m.author === "platform" ? PLATFORM_NAME : m.authorName,
      body: m.body,
      createdAt: m.createdAt.toISOString(),
      attachments: attachments.get(m.id) ?? [],
    })),
  };
}

/** The sender answers in the thread. A resolved sesizare reopens; a closed one takes no reply. */
export async function replyAsSender(
  sender: SupportSender,
  id: string,
  body: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const [ticket] = await db1
    .select({ status: supportTickets.status })
    .from(supportTickets)
    .where(and(eq(supportTickets.id, id), senderScope(sender)))
    .limit(1);
  if (!ticket) return { ok: false, message: "Sesizarea nu există." };
  if (ticket.status === "closed") {
    return { ok: false, message: "Sesizarea este închisă. Trimiteți o sesizare nouă." };
  }
  const now = new Date();
  await db1.transaction(async (tx) => {
    await tx.insert(supportMessages).values({
      ticketId: id,
      author: "cabinet",
      authorClerkUserId: sender.clerkUserId,
      authorName: sender.name.slice(0, 160),
      body,
      createdAt: now,
    });
    await tx
      .update(supportTickets)
      .set({
        lastMessageAt: now,
        cabinetReadAt: now,
        ...(ticket.status === "resolved" ? { status: "in_progress" } : {}),
      })
      .where(eq(supportTickets.id, id));
  });
  return { ok: true };
}

export async function markReadBySender(sender: SupportSender, id: string): Promise<void> {
  await db1
    .update(supportTickets)
    .set({ cabinetReadAt: new Date() })
    .where(and(eq(supportTickets.id, id), senderScope(sender)));
}

/** The cabinet's sesizări with a platform reply not read yet (the menu badge). */
export async function unreadCountForPractice(practiceId: string): Promise<number> {
  const [row] = await db1
    .select({ n: sql<number>`count(*)::int` })
    .from(supportTickets)
    .where(and(eq(supportTickets.source, "cabinet"), eq(supportTickets.practiceId, practiceId), unreadBySender));
  return row?.n ?? 0;
}
