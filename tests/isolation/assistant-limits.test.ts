import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { admitAssistantRequest, READ_ONLY_RO } from "@/features/assistant/server/limits";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { assistantRequest, members, practices } from "@/lib/db/tier1/schema";

// Ticket #103 (spec #67, 3.8): the assistant is refused in read-only grace,
// and per Membru past its pace; each admitted question leaves one row.

async function seed(opts: { billingStatus?: string } = {}) {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_lim_${suffix}`, name: "Cabinet Limite", specialty: "cardiologie", billingStatus: opts.billingStatus ?? "active" })
    .returning({ id: practices.id });
  const mk = async () => {
    const [m] = await db1
      .insert(members)
      .values({ practiceId: practice.id, clerkUserId: `user_${randomUUID().slice(0, 12)}`, role: "physician", displayName: "Dr. Limită" })
      .returning({ id: members.id });
    return { practiceId: practice.id, memberId: m.id, isAdmin: false, clinicalRole: "physician" } as PracticeContext;
  };
  return { a: await mk(), b: await mk() };
}

const limits = { perMinute: 2, perDay: 3 };

describe("assistant limits (#103)", () => {
  it("admits up to the per-minute limit, then asks to wait; a colleague is counted apart", async () => {
    const { a, b } = await seed();
    const now = new Date();
    expect(await admitAssistantRequest(a, limits, now)).toEqual({ ok: true });
    expect(await admitAssistantRequest(a, limits, now)).toEqual({ ok: true });
    const third = await admitAssistantRequest(a, limits, now);
    expect(third).toMatchObject({ ok: false, status: 429 });
    expect(await admitAssistantRequest(b, limits, now)).toEqual({ ok: true });
    const rows = await db1.select().from(assistantRequest).where(eq(assistantRequest.memberId, a.memberId));
    expect(rows).toHaveLength(2);
  });

  it("refuses past the daily limit even when the minute is quiet", async () => {
    const { a } = await seed();
    const earlier = new Date(Date.now() - 2 * 3_600_000);
    for (let i = 0; i < 3; i++) {
      await db1.insert(assistantRequest).values({ practiceId: a.practiceId, memberId: a.memberId, createdAt: earlier });
    }
    const r = await admitAssistantRequest(a, limits);
    expect(r).toMatchObject({ ok: false, status: 429 });
    if (!r.ok) expect(r.error).toContain("24 de ore");
  });

  it("refuses in read-only grace, with the reason, and counts nothing", async () => {
    const { a } = await seed({ billingStatus: "grace" });
    expect(await admitAssistantRequest(a, limits)).toEqual({ ok: false, status: 403, error: READ_ONLY_RO });
    const rows = await db1.select().from(assistantRequest).where(eq(assistantRequest.memberId, a.memberId));
    expect(rows).toHaveLength(0);
  });
});
