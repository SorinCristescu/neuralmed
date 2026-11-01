import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  createTicket,
  getThreadFor,
  listTicketsFor,
  markReadBySender,
  replyAsSender,
  unreadCountForPractice,
  type SupportSender,
} from "@/features/support/server/tickets";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices, supportMessages, supportTickets } from "@/lib/db/tier1/schema";

// Suport (#224): a cabinet's sesizări stay with that cabinet; a demo visitor
// sees only their own; a reply reopens a resolved sesizare; unread counts
// follow the platform's replies.

async function cabinet(): Promise<SupportSender & { source: "cabinet" }> {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_sup_${suffix}`, name: `Cabinet Suport ${suffix}`, specialty: "cardiologie" })
    .returning({ id: practices.id });
  const clerkUserId = `user_${suffix}`;
  const [m] = await db1
    .insert(members)
    .values({ practiceId: practice.id, clerkUserId, role: "none", isAdmin: true, displayName: "Ana Admin" })
    .returning({ id: members.id });
  return { source: "cabinet", practiceId: practice.id, memberId: m.id, clerkUserId, name: "Ana Admin", email: `ana-${suffix}@example.com` };
}

function demoVisitor(): SupportSender {
  return { source: "demo", demoKind: "prospect", clerkUserId: `user_demo_${randomUUID().slice(0, 8)}`, name: "Ion Prospect", email: "ion@example.com" };
}

const input = { category: "bug" as const, subject: "Calendarul nu se încarcă", body: "Apare o eroare la deschidere.", pagePath: "/appointments" };
const meta = { userAgent: "vitest", appVersion: "test" };

async function platformReply(ticketId: string, body = "Ne uităm acum.") {
  // A moment after the sesizare was written, as when the team answers.
  await new Promise((r) => setTimeout(r, 10));
  const at = new Date();
  await db1.insert(supportMessages).values({ ticketId, author: "platform", authorClerkUserId: "user_staff", authorName: "Echipa NeuralMed", body, createdAt: at });
  await db1.update(supportTickets).set({ lastMessageAt: at }).where(eq(supportTickets.id, ticketId));
}

describe("support tickets (#224)", () => {
  it("creates a numbered sesizare with its description as the first message, read by the sender", async () => {
    const a = await cabinet();
    const created = await createTicket(a, input, meta);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.number).toBeGreaterThan(0);
    const thread = await getThreadFor(a, created.id);
    expect(thread).toMatchObject({ number: created.number, category: "bug", subject: input.subject, status: "new", pagePath: "/appointments", unread: false });
    expect(thread?.messages).toEqual([expect.objectContaining({ author: "cabinet", authorName: "Ana Admin", body: input.body })]);
    const [row] = await db1.select().from(supportTickets).where(eq(supportTickets.id, created.id));
    expect(row).toMatchObject({ source: "cabinet", practiceId: a.practiceId, memberId: a.memberId, senderEmail: a.email, userAgent: "vitest" });
  });

  it("numbers sesizări in order", async () => {
    const a = await cabinet();
    const first = await createTicket(a, input, meta);
    const second = await createTicket(a, input, meta);
    expect(first.ok && second.ok && second.number > first.number).toBe(true);
  });

  it("keeps each cabinet's sesizări to itself", async () => {
    const a = await cabinet();
    const b = await cabinet();
    const created = await createTicket(a, input, meta);
    if (!created.ok) throw new Error("not created");
    expect(await listTicketsFor(b)).toEqual([]);
    expect(await getThreadFor(b, created.id)).toBeNull();
    expect(await replyAsSender(b, created.id, "Altcineva")).toMatchObject({ ok: false });
    expect((await listTicketsFor(a)).map((t) => t.id)).toEqual([created.id]);
  });

  it("shows a demo visitor only their own, never a cabinet's", async () => {
    const a = await cabinet();
    const visitor = demoVisitor();
    const other = demoVisitor();
    const mine = await createTicket(visitor, input, meta);
    const cab = await createTicket(a, input, meta);
    if (!mine.ok || !cab.ok) throw new Error("not created");
    expect((await listTicketsFor(visitor)).map((t) => t.id)).toEqual([mine.id]);
    expect(await listTicketsFor(other)).toEqual([]);
    expect(await getThreadFor(visitor, cab.id)).toBeNull();
    expect((await listTicketsFor(a)).map((t) => t.id)).toEqual([cab.id]);
  });

  it("marks a platform reply unread until the cabinet opens it", async () => {
    const a = await cabinet();
    const created = await createTicket(a, input, meta);
    if (!created.ok) throw new Error("not created");
    expect(await unreadCountForPractice(a.practiceId)).toBe(0);
    await platformReply(created.id);
    expect(await unreadCountForPractice(a.practiceId)).toBe(1);
    expect((await listTicketsFor(a))[0].unread).toBe(true);
    await markReadBySender(a, created.id);
    expect(await unreadCountForPractice(a.practiceId)).toBe(0);
    expect((await listTicketsFor(a))[0].unread).toBe(false);
  });

  it("reopens a resolved sesizare when the cabinet answers, and refuses a closed one", async () => {
    const a = await cabinet();
    const created = await createTicket(a, input, meta);
    if (!created.ok) throw new Error("not created");
    await db1.update(supportTickets).set({ status: "resolved" }).where(eq(supportTickets.id, created.id));
    expect(await replyAsSender(a, created.id, "Problema a revenit.")).toEqual({ ok: true });
    const thread = await getThreadFor(a, created.id);
    expect(thread?.status).toBe("in_progress");
    expect(thread?.messages.map((m) => m.body)).toEqual([input.body, "Problema a revenit."]);

    await db1.update(supportTickets).set({ status: "closed" }).where(eq(supportTickets.id, created.id));
    expect(await replyAsSender(a, created.id, "Încă ceva")).toMatchObject({ ok: false });
  });
});
