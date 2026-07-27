import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { listClients } from "@/features/platform/server/clients";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices } from "@/lib/db/tier1/schema";

// Regression: the member count on Platform → Clienți silently read 0 for
// every practice.
//
// The correlated subquery interpolated ${practices.id}, which Drizzle renders
// as a BARE "id". Postgres resolves an unqualified name against the innermost
// scope first, and tier1.members also has an `id` — so the predicate quietly
// became `m.practice_id = m.id`, which is never true. No error, no warning,
// just a wrong number on an operator-facing page.
//
// This test would have caught it: it asserts a NON-ZERO, EXACT count. A test
// that only checked "the query runs" would have passed throughout the bug.

describe("listClients member count", () => {
  it("counts each practice's own members, not zero", async () => {
    const suffix = randomUUID().slice(0, 12);
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_clients_${suffix}`,
        name: `Cabinet Count ${suffix}`,
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });

    // Two members here, and one on a DIFFERENT practice — so a query that
    // ignored the correlation would show 3 and fail just as loudly as one
    // that showed 0.
    await db1.insert(members).values([
      {
        practiceId: practice.id,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "physician",
        displayName: "Dr. Unu",
      },
      {
        practiceId: practice.id,
        clerkUserId: `user_${randomUUID().slice(0, 12)}`,
        role: "assistant",
        displayName: "Asistent Doi",
      },
    ]);

    const [other] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_clients_other_${suffix}`,
        name: `Cabinet Other ${suffix}`,
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    await db1.insert(members).values({
      practiceId: other.id,
      clerkUserId: `user_${randomUUID().slice(0, 12)}`,
      role: "physician",
      displayName: "Dr. Altul",
    });

    const rows = await listClients();
    const mine = rows.find((r) => r.id === practice.id);
    const theirs = rows.find((r) => r.id === other.id);

    expect(mine?.memberCount).toBe(2);
    expect(theirs?.memberCount).toBe(1);
  });
});
