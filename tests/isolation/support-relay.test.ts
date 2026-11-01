import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Production's Clerk, as the relay reads it: users by id with their metadata.
const users = new Map<string, { id: string; fullName: string; primaryEmailAddress: { emailAddress: string }; publicMetadata: unknown }>();
vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: async () => ({
    users: {
      getUser: async (id: string) => {
        const u = users.get(id);
        if (!u) throw Object.assign(new Error("not found"), { status: 404 });
        return u;
      },
      getOrganizationMembershipList: async () => ({ data: [] }),
    },
  }),
  auth: async () => ({ userId: null }),
  currentUser: async () => null,
}));

import { POST } from "@/app/api/support/relay/route";
import { db1 } from "@/lib/db/tier1/client";
import { demoAccess, supportTickets } from "@/lib/db/tier1/schema";

// The Suport relay (#228): only production, only with the secret, only for a
// visitor production itself recognises, and only their own sesizări.

const SECRET = "relay-secret-for-tests-0123456789";
const env = { ...process.env };
beforeEach(() => {
  process.env.SUPPORT_RELAY_SECRET = SECRET;
  delete process.env.DEMO_MODE;
});
afterEach(() => {
  process.env = { ...env };
});

const call = (body: unknown, secret: string | null = SECRET) =>
  POST(
    new NextRequest("https://app.neuralmed.io/api/support/relay", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(secret ? { Authorization: `Bearer ${secret}` } : {}) },
      body: JSON.stringify(body),
    }),
  );

async function prospect(expiresInDays = 7) {
  const expiresAt = new Date(Date.now() + expiresInDays * 86_400_000);
  const [access] = await db1
    .insert(demoAccess)
    .values({ email: `p-${randomUUID().slice(0, 8)}@example.com`, practiceName: "Cabinet Prospect", contactName: "Ion Pop", expiresAt })
    .returning({ id: demoAccess.id });
  const id = `user_${randomUUID().slice(0, 12)}`;
  users.set(id, {
    id,
    fullName: "Ion Pop",
    primaryEmailAddress: { emailAddress: "ion@example.com" },
    publicMetadata: { demoAccess: { kind: "prospect", accessId: access.id, expiresAt: expiresAt.toISOString() } },
  });
  return { id, accessId: access.id };
}

const create = (clerkUserId: string) => ({
  op: "create",
  clerkUserId,
  orgId: null,
  input: { category: "question", subject: "Cum export pacienții?", body: "Unde găsesc exportul?", pagePath: "/patients" },
  attachments: [],
  meta: { userAgent: "vitest", appVersion: null },
});

describe("support relay (#228)", () => {
  it("refuses without the secret or with a wrong one, and is not served by the demo", async () => {
    const p = await prospect();
    expect((await call({ op: "list", clerkUserId: p.id }, null)).status).toBe(401);
    expect((await call({ op: "list", clerkUserId: p.id }, "wrong")).status).toBe(401);
    process.env.DEMO_MODE = "1";
    expect((await call({ op: "list", clerkUserId: p.id })).status).toBe(404);
  });

  it("refuses an unknown visitor and a prospect whose access has expired", async () => {
    expect((await call({ op: "list", clerkUserId: "user_nobody" })).status).toBe(403);
    const expired = await prospect(-1);
    expect((await call({ op: "list", clerkUserId: expired.id })).status).toBe(403);
  });

  it("stores a prospect's sesizare in production, marked demo with their access", async () => {
    const p = await prospect();
    const res = await call(create(p.id));
    expect(res.status).toBe(200);
    const created = await res.json();
    expect(created).toMatchObject({ ok: true });
    const [row] = await db1.select().from(supportTickets).where(eq(supportTickets.id, created.id));
    expect(row).toMatchObject({ source: "demo", demoKind: "prospect", demoAccessId: p.accessId, senderName: "Ion Pop", senderEmail: "ion@example.com" });

    const list = await (await call({ op: "list", clerkUserId: p.id })).json();
    expect(list.map((t: { id: string }) => t.id)).toEqual([created.id]);
    const view = await (await call({ op: "thread", clerkUserId: p.id, id: created.id })).json();
    expect(view.thread.messages[0].body).toBe("Unde găsesc exportul?");
  });

  it("never shows one visitor another's sesizare", async () => {
    const a = await prospect();
    const b = await prospect();
    const created = await (await call(create(a.id))).json();
    expect(await (await call({ op: "list", clerkUserId: b.id })).json()).toEqual([]);
    expect(await (await call({ op: "thread", clerkUserId: b.id, id: created.id })).json()).toBeNull();
    expect(await (await call({ op: "reply", clerkUserId: b.id, id: created.id, body: "Nu e al meu" })).json()).toMatchObject({ ok: false });
  });
});
