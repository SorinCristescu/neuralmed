import { randomUUID } from "node:crypto";

import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";

import { rolloutAllInto, rolloutTemplate } from "@/features/platform/server/rollout";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates, formTemplateVersions, platformFormTemplates, practices } from "@/lib/db/tier1/schema";

// Platformă → Șabloane → «Activ în toate cabinetele» (0100, plan Pas 3b):
// every cabinet gets a PUBLISHED copy, the copies the platform manages follow
// new versions, a copy the cabinet changed is left alone.

const KEY = `rollout_${randomUUID().slice(0, 8)}`;
const schema = (title: string) => ({
  title,
  locale: "ro",
  fields: [{ key: "motiv", label: "Motivul vizitei", type: "textarea", required: true }],
});

let platformId = "";
let practiceA = "";
let practiceB = "";

async function forkOf(practiceId: string) {
  const [fork] = await db1
    .select()
    .from(formTemplates)
    .where(and(eq(formTemplates.practiceId, practiceId), eq(formTemplates.sourceStarterKey, KEY)));
  return fork;
}

async function newPractice(name: string) {
  const [p] = await db1
    .insert(practices)
    .values({ clerkOrgId: `org_rollout_${randomUUID().slice(0, 10)}`, name, specialty: "cardiologie" })
    .returning({ id: practices.id });
  return p.id;
}

describe("template rollout to every cabinet", () => {
  beforeAll(async () => {
    const [row] = await db1
      .insert(platformFormTemplates)
      .values({ key: KEY, kind: "previsit_intake", name: "Chestionar test", schema: schema("v1"), appliesToAll: true })
      .returning({ id: platformFormTemplates.id });
    platformId = row.id;
    practiceA = await newPractice("Cabinet Rollout A");
    practiceB = await newPractice("Cabinet Rollout B");
  });

  it("publishes a managed copy in a cabinet that has none", async () => {
    const report = await rolloutTemplate(KEY, { practiceIds: [practiceA, practiceB] });
    expect(report).toEqual({ created: 2, updated: 0, kept: 0 });
    const fork = await forkOf(practiceA);
    expect(fork).toMatchObject({ status: "active", currentVersion: 1, managedByPlatform: true });
    const [v1] = await db1.select().from(formTemplateVersions).where(eq(formTemplateVersions.templateId, fork.id));
    expect(v1.publishedAt).not.toBeNull();
  });

  it("is idempotent", async () => {
    expect(await rolloutTemplate(KEY, { practiceIds: [practiceA, practiceB] })).toEqual({ created: 0, updated: 0, kept: 2 });
  });

  it("a new platform version reaches managed copies, not a copy the cabinet changed", async () => {
    // Cabinet B published its own version: the platform only offers updates now.
    const b = await forkOf(practiceB);
    await db1.update(formTemplates).set({ managedByPlatform: false }).where(eq(formTemplates.id, b.id));

    await db1
      .update(platformFormTemplates)
      .set({ schema: schema("v2"), version: 2 })
      .where(eq(platformFormTemplates.id, platformId));
    const report = await rolloutTemplate(KEY, { practiceIds: [practiceA, practiceB] });
    expect(report).toEqual({ created: 0, updated: 1, kept: 1 });

    const a = await forkOf(practiceA);
    expect(a).toMatchObject({ currentVersion: 2, sourceVersion: 2, managedByPlatform: true });
    const [v2] = await db1
      .select({ schema: formTemplateVersions.schema })
      .from(formTemplateVersions)
      .where(and(eq(formTemplateVersions.templateId, a.id), eq(formTemplateVersions.version, 2)));
    expect((v2.schema as { title: string }).title).toBe("v2");
    expect((await forkOf(practiceB)).currentVersion).toBe(1);
  });

  it("a new cabinet gets every «toate cabinetele» template", async () => {
    const c = await newPractice("Cabinet Rollout C");
    await rolloutAllInto(c);
    expect(await forkOf(c)).toMatchObject({ status: "active", managedByPlatform: true });
  });

  // 7.6: the cabinet archived its copy; every platform save used to make a
  // new one. The archive wins.
  it("a cabinet that archived its copy keeps it archived — no new copy, on any save", async () => {
    const d = await newPractice("Cabinet Rollout D");
    await rolloutTemplate(KEY, { practiceIds: [d] });
    const copy = await forkOf(d);
    await db1.update(formTemplates).set({ status: "archived" }).where(eq(formTemplates.id, copy.id));

    expect(await rolloutTemplate(KEY, { practiceIds: [d] })).toEqual({ created: 0, updated: 0, kept: 1 });
    await rolloutAllInto(d);
    await db1.update(platformFormTemplates).set({ version: 3 }).where(eq(platformFormTemplates.id, platformId));
    expect(await rolloutTemplate(KEY, { practiceIds: [d] })).toEqual({ created: 0, updated: 0, kept: 1 });

    const copies = await db1
      .select({ id: formTemplates.id, status: formTemplates.status })
      .from(formTemplates)
      .where(and(eq(formTemplates.practiceId, d), eq(formTemplates.sourceStarterKey, KEY)));
    expect(copies).toEqual([{ id: copy.id, status: "archived" }]);
  });
});

