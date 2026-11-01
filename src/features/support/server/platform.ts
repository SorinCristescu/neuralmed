import "server-only";

import { and, asc, desc, eq, isNull, or, sql } from "drizzle-orm";

import {
  type SupportCategory,
  type SupportMessage,
  type SupportStatus,
} from "@/features/support/support";
import { realPracticeIdsSql } from "@/features/platform/realPractices";
import { attachmentsByMessage } from "@/features/support/server/attachments";
import { db1 } from "@/lib/db/tier1/client";
import { demoAccess, demoRequests, practices, supportMessages, supportTickets } from "@/lib/db/tier1/schema";

// Platformă › Suport (docs/plans/suport-cabinete.md, #225): every sesizare,
// unscoped like the rest of the platform (features/platform/server/clients.ts).
// The pages and actions check requirePlatformCap("support") first.
// Test fixtures (isolation-test cabinets) stay out; demo rows always show.

export type DemoKind = "prospect" | "staff" | "org";

export type PlatformTicketRow = {
  id: string;
  number: number;
  source: "cabinet" | "demo";
  demoKind: DemoKind | null;
  category: SupportCategory;
  subject: string;
  status: SupportStatus;
  senderName: string;
  senderEmail: string | null;
  practiceId: string | null;
  practiceName: string | null;
  /** A prospect's access: who they said they are. */
  prospect: { practiceName: string; contactName: string; email: string } | null;
  createdAt: string; // ISO
  lastMessageAt: string; // ISO
  /** A cabinet message the team has not read yet. */
  unread: boolean;
  githubIssue: { number: number; url: string } | null;
};

export type PlatformTicket = PlatformTicketRow & {
  pagePath: string | null;
  userAgent: string | null;
  appVersion: string | null;
  closedAt: string | null;
  demoType: string | null;
  accessExpiresAt: string | null;
  messages: SupportMessage[];
};

const visible = or(eq(supportTickets.source, "demo"), sql`${supportTickets.practiceId} in ${realPracticeIdsSql}`);

// The outer table named in full (see tickets.ts: a bare "id" would be the message's).
const unreadByPlatform = sql<boolean>`exists (
  select 1 from tier1.support_messages m
  where m.ticket_id = "support_tickets"."id"
    and m.author = 'cabinet'
    and m.created_at > coalesce("support_tickets"."platform_read_at", '-infinity'::timestamptz)
)`;

const rowColumns = {
  id: supportTickets.id,
  number: supportTickets.number,
  source: supportTickets.source,
  demoKind: supportTickets.demoKind,
  category: supportTickets.category,
  subject: supportTickets.subject,
  status: supportTickets.status,
  senderName: supportTickets.senderName,
  senderEmail: supportTickets.senderEmail,
  practiceId: supportTickets.practiceId,
  practiceName: practices.name,
  accessPracticeName: demoAccess.practiceName,
  accessContactName: demoAccess.contactName,
  accessEmail: demoAccess.email,
  createdAt: supportTickets.createdAt,
  lastMessageAt: supportTickets.lastMessageAt,
  unread: unreadByPlatform,
  githubIssueNumber: supportTickets.githubIssueNumber,
  githubIssueUrl: supportTickets.githubIssueUrl,
};

type RawRow = {
  id: string;
  number: number;
  source: string;
  demoKind: string | null;
  category: string;
  subject: string;
  status: string;
  senderName: string;
  senderEmail: string | null;
  practiceId: string | null;
  practiceName: string | null;
  accessPracticeName: string | null;
  accessContactName: string | null;
  accessEmail: string | null;
  createdAt: Date;
  lastMessageAt: Date;
  unread: boolean;
  githubIssueNumber: number | null;
  githubIssueUrl: string | null;
};

function toRow(r: RawRow): PlatformTicketRow {
  return {
    id: r.id,
    number: r.number,
    source: r.source as "cabinet" | "demo",
    demoKind: (r.demoKind as DemoKind | null) ?? null,
    category: r.category as SupportCategory,
    subject: r.subject,
    status: r.status as SupportStatus,
    senderName: r.senderName,
    senderEmail: r.senderEmail,
    practiceId: r.practiceId,
    practiceName: r.practiceName,
    prospect:
      r.accessPracticeName && r.accessContactName && r.accessEmail
        ? { practiceName: r.accessPracticeName, contactName: r.accessContactName, email: r.accessEmail }
        : null,
    createdAt: r.createdAt.toISOString(),
    lastMessageAt: r.lastMessageAt.toISOString(),
    unread: r.unread === true,
    githubIssue: r.githubIssueNumber && r.githubIssueUrl ? { number: r.githubIssueNumber, url: r.githubIssueUrl } : null,
  };
}

function baseQuery() {
  return db1
    .select(rowColumns)
    .from(supportTickets)
    .leftJoin(practices, eq(practices.id, supportTickets.practiceId))
    .leftJoin(demoAccess, eq(demoAccess.id, supportTickets.demoAccessId));
}

/** Every sesizare, the latest activity first. */
export async function listTicketsForPlatform(filter: { practiceId?: string } = {}): Promise<PlatformTicketRow[]> {
  const rows = await baseQuery()
    .where(filter.practiceId ? and(visible, eq(supportTickets.practiceId, filter.practiceId)) : visible)
    .orderBy(desc(supportTickets.lastMessageAt))
    .limit(500);
  return rows.map(toRow);
}

export async function getTicketForPlatform(id: string): Promise<PlatformTicket | null> {
  const [row] = await db1
    .select({
      ...rowColumns,
      pagePath: supportTickets.pagePath,
      userAgent: supportTickets.userAgent,
      appVersion: supportTickets.appVersion,
      closedAt: supportTickets.closedAt,
      demoType: demoRequests.demoType,
      accessExpiresAt: demoAccess.expiresAt,
    })
    .from(supportTickets)
    .leftJoin(practices, eq(practices.id, supportTickets.practiceId))
    .leftJoin(demoAccess, eq(demoAccess.id, supportTickets.demoAccessId))
    .leftJoin(demoRequests, eq(demoRequests.id, demoAccess.requestId))
    .where(and(eq(supportTickets.id, id), visible))
    .limit(1);
  if (!row) return null;
  const messages = await db1
    .select()
    .from(supportMessages)
    .where(eq(supportMessages.ticketId, id))
    .orderBy(asc(supportMessages.createdAt));
  const attachments = await attachmentsByMessage(messages.map((m) => m.id));
  return {
    ...toRow(row),
    pagePath: row.pagePath,
    userAgent: row.userAgent,
    appVersion: row.appVersion,
    closedAt: row.closedAt?.toISOString() ?? null,
    demoType: row.demoType,
    accessExpiresAt: row.accessExpiresAt?.toISOString() ?? null,
    messages: messages.map((m) => ({
      id: m.id,
      author: m.author as "cabinet" | "platform",
      authorName: m.authorName,
      body: m.body,
      createdAt: m.createdAt.toISOString(),
      attachments: attachments.get(m.id) ?? [],
    })),
  };
}

export type PlatformReply =
  | {
      ok: true;
      number: number;
      subject: string;
      source: "cabinet" | "demo";
      senderName: string;
      senderEmail: string | null;
      /** The cabinet's contact address, when the sender has none (#227). */
      practiceEmail: string | null;
    }
  | { ok: false; message: string };

/** The team answers. A new sesizare moves to «În lucru»; a closed one takes no reply. */
export async function replyAsPlatform(
  staff: { clerkUserId: string; name: string },
  id: string,
  body: string,
): Promise<PlatformReply> {
  const [t] = await db1
    .select({
      status: supportTickets.status,
      number: supportTickets.number,
      subject: supportTickets.subject,
      source: supportTickets.source,
      senderName: supportTickets.senderName,
      senderEmail: supportTickets.senderEmail,
      practiceEmail: practices.contactEmail,
    })
    .from(supportTickets)
    .leftJoin(practices, eq(practices.id, supportTickets.practiceId))
    .where(and(eq(supportTickets.id, id), visible))
    .limit(1);
  if (!t) return { ok: false, message: "Sesizarea nu există." };
  if (t.status === "closed") return { ok: false, message: "Sesizarea este închisă. Redeschideți-o înainte de a răspunde." };
  const now = new Date();
  await db1.transaction(async (tx) => {
    await tx.insert(supportMessages).values({
      ticketId: id,
      author: "platform",
      authorClerkUserId: staff.clerkUserId,
      authorName: staff.name.slice(0, 160),
      body,
      createdAt: now,
    });
    await tx
      .update(supportTickets)
      .set({ lastMessageAt: now, platformReadAt: now, ...(t.status === "new" ? { status: "in_progress" } : {}) })
      .where(eq(supportTickets.id, id));
  });
  return {
    ok: true,
    number: t.number,
    subject: t.subject,
    source: t.source as "cabinet" | "demo",
    senderName: t.senderName,
    senderEmail: t.senderEmail,
    practiceEmail: t.practiceEmail ?? null,
  };
}

export async function setTicketStatus(id: string, status: SupportStatus): Promise<void> {
  await db1
    .update(supportTickets)
    .set({ status, closedAt: status === "closed" ? new Date() : null })
    .where(eq(supportTickets.id, id));
}

export async function markReadByPlatform(id: string): Promise<void> {
  await db1.update(supportTickets).set({ platformReadAt: new Date() }).where(eq(supportTickets.id, id));
}

/** Sesizări with a cabinet message the team has not read (the menu badge). */
export async function platformUnreadCount(): Promise<number> {
  const [row] = await db1
    .select({ n: sql<number>`count(*)::int` })
    .from(supportTickets)
    .where(and(visible, unreadByPlatform));
  return row?.n ?? 0;
}

/** Stores the sesizare's GitHub issue; false when it already has one. */
export async function recordGithubIssue(id: string, issue: { number: number; url: string }): Promise<boolean> {
  const rows = await db1
    .update(supportTickets)
    .set({ githubIssueNumber: issue.number, githubIssueUrl: issue.url })
    .where(and(eq(supportTickets.id, id), isNull(supportTickets.githubIssueNumber)))
    .returning({ id: supportTickets.id });
  return rows.length > 0;
}
