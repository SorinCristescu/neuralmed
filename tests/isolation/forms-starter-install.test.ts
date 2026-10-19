import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { archiveTemplateForContext } from "@/features/forms/server/archive";
import { createFromStarterForContext } from "@/features/forms/server/starter";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, practices } from "@/lib/db/tier1/schema";

// One live fork per starter per practice: installing a starter the practice
// already has (and has not archived) returns the existing form instead of a
// second identical row — consent assignment resolves forms by starter key.

const STARTER = "consent_gdpr_health_data";
let practiceId = "";

const admin = (): PracticeContext => ({
  practiceId,
  memberId: randomUUID(),
  isAdmin: true,
  clinicalRole: "physician",
});

async function liveForks() {
  return db1
    .select({ id: formTemplates.id, status: formTemplates.status })
    .from(formTemplates)
    .where(
      and(
        eq(formTemplates.practiceId, practiceId),
        eq(formTemplates.sourceStarterKey, STARTER),
      ),
    );
}

describe("starter install", () => {
  it("seeds a practice", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Șabloane",
        specialty: "general",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;
  });

  it("installs once, then REFUSES a second copy and names the existing one", async () => {
    const first = await createFromStarterForContext(admin(), { starterKey: STARTER });
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = await createFromStarterForContext(admin(), { starterKey: STARTER });
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.error.code).toBe("CONFLICT");
      expect(second.error.existingTemplateId).toBe(first.templateId);
    }
    expect(await liveForks()).toHaveLength(1);
  });

  it("concurrent installs still leave exactly one fork", async () => {
    const [existing] = await liveForks();
    await archiveTemplateForContext(admin(), { templateId: existing.id });

    const results = await Promise.all([
      createFromStarterForContext(admin(), { starterKey: STARTER }),
      createFromStarterForContext(admin(), { starterKey: STARTER }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const live = (await liveForks()).filter((f) => f.status !== "archived");
    expect(live).toHaveLength(1);
  });

  it("an ARCHIVED fork does not block a fresh install", async () => {
    for (const f of await liveForks()) {
      if (f.status !== "archived") {
        await archiveTemplateForContext(admin(), { templateId: f.id });
      }
    }
    const again = await createFromStarterForContext(admin(), { starterKey: STARTER });
    expect(again.ok).toBe(true);
  });
});
