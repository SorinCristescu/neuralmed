import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  listStarterCatalogue,
  resolveStarter,
  savePlatformTemplate,
  seedFromStarters,
  setPlatformTemplateActive,
} from "@/features/platform/server/formTemplates";
import { STARTERS } from "@/features/forms/starters";
import { db1 } from "@/lib/db/tier1/client";
import { platformFormTemplates } from "@/lib/db/tier1/schema";

// W2 — platform default templates: publish-grade validation on save, the
// platform-overrides-code merge, and inactive rows deliberately shadowing
// their code fallback. Cleanup deletes the test keys (shared dev DB).

const customKey = `test_tpl_${randomUUID().slice(0, 8).replaceAll("-", "")}`;
const overrideKey = "intake_generic"; // exists in the code STARTERS

const VALID_SCHEMA = {
  title: "Șablon test",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motivul vizitei", type: "textarea", required: true },
  ],
};

async function cleanup() {
  await db1
    .delete(platformFormTemplates)
    .where(eq(platformFormTemplates.key, customKey));
  await db1
    .delete(platformFormTemplates)
    .where(eq(platformFormTemplates.key, overrideKey));
}

describe("platform default form templates", () => {
  it("rejects an invalid schema with the publish gate; accepts a valid one", async () => {
    await cleanup();

    const bad = await savePlatformTemplate({
      key: customKey,
      kind: "previsit_intake",
      name: "Invalid",
      schema: { title: "x" }, // no fields/locale — must fail validateForPublish
    });
    expect(bad.ok).toBe(false);

    const badKey = await savePlatformTemplate({
      key: "Bad Key!",
      kind: "previsit_intake",
      name: "Invalid",
      schema: VALID_SCHEMA,
    });
    expect(badKey.ok).toBe(false);

    const good = await savePlatformTemplate({
      key: customKey,
      kind: "previsit_intake",
      name: "Chestionar de test",
      schema: VALID_SCHEMA,
    });
    expect(good.ok).toBe(true);
  });

  it("the catalogue merges code starters + platform rows; platform wins by key", async () => {
    const saved = await savePlatformTemplate({
      key: overrideKey,
      kind: STARTERS[overrideKey].kind,
      name: "Chestionar generic (ediția platformei)",
      schema: VALID_SCHEMA,
    });
    expect(saved.ok).toBe(true);

    const catalogue = await listStarterCatalogue();
    const keys = catalogue.map((c) => c.key);
    // Code starters still present…
    expect(keys).toContain("cardiology_clinical_note");
    // …the custom platform template appears…
    expect(keys).toContain(customKey);
    // …and the platform row overrides the code starter's name.
    const overridden = catalogue.find((c) => c.key === overrideKey);
    expect(overridden?.name).toBe("Chestionar generic (ediția platformei)");

    const resolved = await resolveStarter(overrideKey);
    expect(resolved?.name).toBe("Chestionar generic (ediția platformei)");
  });

  it("an INACTIVE platform row shadows its code fallback (deliberate kill-switch)", async () => {
    const row = await db1.query.platformFormTemplates.findFirst({
      where: eq(platformFormTemplates.key, overrideKey),
      columns: { id: true },
    });
    await setPlatformTemplateActive({ id: row!.id, active: false });

    expect(await resolveStarter(overrideKey)).toBeNull();
    // The kill-switch hides the key from the catalogue too — the list never
    // offers what resolution would refuse.
    const catalogue = await listStarterCatalogue();
    expect(catalogue.find((c) => c.key === overrideKey)).toBeUndefined();
  });

  it("seedFromStarters never overwrites existing rows", async () => {
    const first = await seedFromStarters();
    // Some keys may pre-exist in the shared DB; a second run imports zero.
    const second = await seedFromStarters();
    expect(second.imported).toBe(0);
    expect(first.imported).toBeGreaterThanOrEqual(0);

    // The inactive override row survived the seed (no overwrite).
    const row = await db1.query.platformFormTemplates.findFirst({
      where: eq(platformFormTemplates.key, overrideKey),
      columns: { active: true, name: true },
    });
    expect(row?.active).toBe(false);
    expect(row?.name).toBe("Chestionar generic (ediția platformei)");

    await cleanup();
  });
});
