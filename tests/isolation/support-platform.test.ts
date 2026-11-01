import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  getTicketForPlatform,
  listTicketsForPlatform,
  markReadByPlatform,
  platformUnreadCount,
  recordGithubIssue,
  replyAsPlatform,
  setTicketStatus,
} from "@/features/support/server/platform";
import { createTicket, getThreadFor, replyAsSender, type SupportSender } from "@/features/support/server/tickets";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Platformă › Suport (#225): the team sees every real cabinet's and every
// demo visitor's sesizări (not the test fixtures), answers, sets the state
// and opens one GitHub issue per sesizare.

const alnum = () => randomUUID().replace(/-/g, "").slice(0, 27).padEnd(27, "a");

async function cabinet(real: boolean): Promise<SupportSender & { source: "cabinet" }> {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: real ? `org_${alnum()}` : `org_sup_${suffix}`, name: `Cabinet ${suffix}`, specialty: "cardiologie" })
    .returning({ id: practices.id });
  const clerkUserId = `user_${suffix}`;
  const [m] = await db1
    .insert(members)
    .values({ practiceId: practice.id, clerkUserId, role: "none", isAdmin: true, displayName: "Ana Admin" })
    .returning({ id: members.id });
  return { source: "cabinet", practiceId: practice.id, memberId: m.id, clerkUserId, name: "Ana Admin", email: "ana@example.com" };
}

const input = { category: "improvement" as const, subject: "Export în Excel", body: "Ar fi util un export.", pagePath: "/reports" };
const meta = { userAgent: "vitest", appVersion: "test" };
const staff = { clerkUserId: "user_staff_1", name: "Maria Vânzări" };

async function created(sender: SupportSender) {
  const r = await createTicket(sender, input, meta);
  if (!r.ok) throw new Error("not created");
  return r;
}

describe("support on the platform (#225)", () => {
  it("lists real cabinets and the demo, never the test fixtures", async () => {
    const real = await created(await cabinet(true));
    const fixture = await created(await cabinet(false));
    const demo = await created({ source: "demo", demoKind: "staff", clerkUserId: `user_${randomUUID().slice(0, 8)}`, name: "Echipa", email: null });
    const ids = (await listTicketsForPlatform()).map((t) => t.id);
    expect(ids).toContain(real.id);
    expect(ids).toContain(demo.id);
    expect(ids).not.toContain(fixture.id);
  });

  it("a reply reaches the cabinet as unread, names the staff member on the platform, and starts the work", async () => {
    const sender = await cabinet(true);
    const t = await created(sender);
    expect((await getTicketForPlatform(t.id))?.unread).toBe(true);
    const reply = await replyAsPlatform(staff, t.id, "Îl adăugăm luna aceasta.");
    expect(reply).toMatchObject({ ok: true, number: t.number, senderEmail: "ana@example.com" });

    const onPlatform = await getTicketForPlatform(t.id);
    expect(onPlatform).toMatchObject({ status: "in_progress", unread: false });
    expect(onPlatform?.messages.at(-1)).toMatchObject({ author: "platform", authorName: "Maria Vânzări" });

    const onCabinet = await getThreadFor(sender, t.id);
    expect(onCabinet?.unread).toBe(true);
    expect(onCabinet?.messages.at(-1)).toMatchObject({ author: "platform", authorName: "Echipa NeuralMed" });
  });

  it("counts the sesizări with a cabinet message the team has not read", async () => {
    const sender = await cabinet(true);
    const t = await created(sender);
    const before = await platformUnreadCount();
    await markReadByPlatform(t.id);
    expect(await platformUnreadCount()).toBe(before - 1);
    await replyAsSender(sender, t.id, "Revin cu un detaliu.");
    expect(await platformUnreadCount()).toBe(before);
  });

  it("sets the state; closing stamps the time, reopening clears it", async () => {
    const t = await created(await cabinet(true));
    await setTicketStatus(t.id, "closed");
    expect((await getTicketForPlatform(t.id))?.closedAt).not.toBeNull();
    await setTicketStatus(t.id, "in_progress");
    expect((await getTicketForPlatform(t.id))).toMatchObject({ status: "in_progress", closedAt: null });
  });

  it("keeps the first GitHub issue", async () => {
    const t = await created(await cabinet(true));
    expect(await recordGithubIssue(t.id, { number: 501, url: "https://github.com/o/r/issues/501" })).toBe(true);
    expect(await recordGithubIssue(t.id, { number: 502, url: "https://github.com/o/r/issues/502" })).toBe(false);
    expect((await getTicketForPlatform(t.id))?.githubIssue).toEqual({ number: 501, url: "https://github.com/o/r/issues/501" });
  });
});
