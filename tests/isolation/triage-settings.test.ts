import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  getTriageSettingsForContext,
  saveTriageSettingsForContext,
} from "@/features/reception/server/triageSettings";
import { triageMessage, triageSettingsFrom } from "@/features/reception/triage";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

// TASK-083: the settings round-trip, the removal whitelist (only seeded
// keywords are removable), and the "extension takes effect on next inbound"
// verify clause — the exact settings the webhook reads feed triageMessage.

let practiceId = "";

const admin = (): PracticeContext => ({
  practiceId,
  memberId: randomUUID(),
  isAdmin: true,
  clinicalRole: "none",
});

async function storedSettings() {
  const row = await db1.query.practices.findFirst({
    where: eq(practices.id, practiceId),
    columns: { settings: true },
  });
  return triageSettingsFrom(row?.settings);
}

describe("triage keyword settings", () => {
  it("seeds a practice and reads defaults", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Triaj",
        specialty: "general",
        // Pre-existing unrelated settings must survive the save.
        settings: { some: "value" },
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const view = await getTriageSettingsForContext(admin());
    expect(view).toBeTruthy();
    expect(view!.seeded.length).toBeGreaterThan(50);
    expect(view!.seeded.every((s) => !s.removed)).toBe(true);
    expect(view!.extraKeywords).toEqual([]);
  });

  it("saves additions + a seeded removal; unrelated settings survive", async () => {
    const result = await saveTriageSettingsForContext(admin(), {
      extraKeywords: ["  reacție alergică severă  ", "reacție alergică severă"],
      removedSeeded: ["durere in piept"],
    });
    expect(result.ok).toBe(true);

    const stored = await storedSettings();
    expect(stored.extraKeywords).toEqual(["reacție alergică severă"]);
    expect(stored.removedSeeded).toEqual(["durere in piept"]);

    const row = await db1.query.practices.findFirst({
      where: eq(practices.id, practiceId),
      columns: { settings: true },
    });
    expect((row?.settings as Record<string, unknown>).some).toBe("value");

    const view = await getTriageSettingsForContext(admin());
    expect(view!.seeded.find((s) => s.keyword === "durere in piept")?.removed).toBe(
      true,
    );
    expect(view!.seeded.find((s) => s.keyword === "infarct")?.removed).toBe(false);
  });

  it("the saved settings drive the NEXT inbound message's triage", async () => {
    const stored = await storedSettings();
    // The practice's new extension fires…
    expect(
      triageMessage("am o reactie alergica severa", stored.extraKeywords, stored.removedSeeded)
        .urgent,
    ).toBe(true);
    // …the removed seed no longer fires alone…
    expect(
      triageMessage("durere in piept", stored.extraKeywords, stored.removedSeeded)
        .urgent,
    ).toBe(false);
    // …and untouched seeds keep firing.
    expect(
      triageMessage("cred ca e infarct", stored.extraKeywords, stored.removedSeeded)
        .urgent,
    ).toBe(true);
  });

  it("refuses removals that are not seeded keywords", async () => {
    const result = await saveTriageSettingsForContext(admin(), {
      extraKeywords: [],
      removedSeeded: ["programare"],
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("VALIDATION");
  });

  it("caps additions and refuses empty-normalizing keywords", async () => {
    const tooMany = Array.from({ length: 101 }, (_, i) => `cuvant${i}`);
    const capped = await saveTriageSettingsForContext(admin(), {
      extraKeywords: tooMany,
      removedSeeded: [],
    });
    expect(capped.ok).toBe(false);

    const junk = await saveTriageSettingsForContext(admin(), {
      extraKeywords: ["!!!"],
      removedSeeded: [],
    });
    expect(junk.ok).toBe(false);
  });
});
