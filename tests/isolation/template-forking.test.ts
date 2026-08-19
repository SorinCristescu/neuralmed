import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { deriveLockedKeys } from "@/features/forms/fork-rules";
import {
  acknowledgeUpstream,
  applyMandatedMerge,
  listMergeLog,
  listUpstreamUpdates,
} from "@/features/forms/server/upstream";
import { savePlatformTemplate } from "@/features/platform/server/formTemplates";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  formTemplateVersions,
  platformFormTemplates,
  practices,
  templateLineage,
} from "@/lib/db/tier1/schema";

// W8 acceptance (spec Phase H gate, :1154): "a fork can add a field but cannot
// remove a locked one, cannot downgrade a safety type, and cannot restyle a
// statutory form; a mandated consent update merges automatically, everything
// else asks."
//
// ⚠️ R4 IS THE TEST THAT MATTERS MOST HERE. implementation-plan.md §6:
// "W8 removes a safety property. Snapshot-on-copy currently makes it
// IMPOSSIBLE for a platform edit to disturb a practice's active form."
// The last group asserts that property still holds — an ordinary platform edit
// must change NOTHING about a practice's live template, and only the two §5.5
// categories may, with a log entry.

const starterKey = `test_fork_${randomUUID().slice(0, 8).replaceAll("-", "")}`;
let practiceId = "";
let forkId = "";

const V1 = {
  title: "Consimțământ test",
  locale: "ro" as const,
  fields: [
    { key: "motiv", label: "Motiv", type: "textarea" as const, required: false },
    {
      key: "acord_date",
      label: "Sunt de acord cu prelucrarea datelor",
      type: "checkbox" as const,
      required: true,
      legalCore: true,
    },
    {
      key: "diagnostic",
      label: "Diagnostic",
      type: "text" as const,
      required: true,
      safetyType: "icd10" as const,
    },
  ],
};

/**
 * Fork without going through the Clerk-bound server action.
 *
 * ⚠️ The version is READ from the platform row, never passed in. A fork
 * recorded as being ahead of its origin is silently never notified — which is
 * exactly what an earlier draft of this test did to itself. In production
 * createFromStarter takes it from resolveStarter, so it is always accurate;
 * the fixture has to be equally accurate or it tests nothing.
 */
async function forkStarter(schema: unknown) {
  const [platform] = await db1
    .select({ version: platformFormTemplates.version })
    .from(platformFormTemplates)
    .where(eq(platformFormTemplates.key, starterKey));
  const version = platform.version;
  const [tpl] = await db1
    .insert(formTemplates)
    .values({
      practiceId,
      kind: "consent",
      name: "Consimțământ (fork)",
      status: "active",
      currentVersion: 1,
      source: "starter_template",
      sourceStarterKey: starterKey,
      sourceVersion: version,
      lockedFieldKeys: deriveLockedKeys(schema as never),
    })
    .returning({ id: formTemplates.id });
  await db1.insert(formTemplateVersions).values({
    templateId: tpl.id,
    version: 1,
    schema,
    publishedAt: new Date(),
  });
  await db1.insert(templateLineage).values({
    practiceTemplateId: tpl.id,
    sourceStarterKey: starterKey,
    forkedFromVersion: version,
    upstreamVersionSeen: version,
  });
  return tpl.id;
}

afterAll(async () => {
  await db1
    .delete(platformFormTemplates)
    .where(eq(platformFormTemplates.key, starterKey));
  if (practiceId) {
    await db1.delete(practices).where(eq(practices.id, practiceId));
  }
});

describe("W8 — platform library and practice forking", () => {
  beforeAll(async () => {
    const [p] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_fork_${randomUUID().slice(0, 10)}`,
        name: "Cabinet Fork",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });
    practiceId = p.id;

    const saved = await savePlatformTemplate({
      key: starterKey,
      kind: "consent",
      name: "Consimțământ platformă",
      schema: V1,
    });
    expect(saved.ok).toBe(true);

    forkId = await forkStarter(V1);
  });

  // -------------------------------------------------------------------------
  // The fork records what it inherited
  // -------------------------------------------------------------------------

  it("a fork stores its origin, its version and its locked core", async () => {
    const [row] = await db1
      .select({
        sourceStarterKey: formTemplates.sourceStarterKey,
        sourceVersion: formTemplates.sourceVersion,
        lockedFieldKeys: formTemplates.lockedFieldKeys,
      })
      .from(formTemplates)
      .where(eq(formTemplates.id, forkId));

    expect(row.sourceStarterKey).toBe(starterKey);
    expect(row.sourceVersion).toBe(1);
    // Exactly the safety-typed and legalCore fields — never `motiv`.
    expect([...row.lockedFieldKeys].sort()).toEqual(["acord_date", "diagnostic"]);
  });

  it("a fresh fork has NO pending update — it is up to date by definition", async () => {
    expect(await listUpstreamUpdates(practiceId)).toEqual([]);
  });

  // -------------------------------------------------------------------------
  // §5.5 — notification, and the practice's choice
  // -------------------------------------------------------------------------

  it("an ordinary platform edit notifies, and does NOT auto-merge", async () => {
    await savePlatformTemplate({
      key: starterKey,
      kind: "consent",
      name: "Consimțământ platformă",
      schema: {
        ...V1,
        fields: [...V1.fields, { key: "nou", label: "Câmp nou", type: "text", required: false }],
      },
      changeNote: "Am adăugat un câmp opțional.",
    });

    const updates = await listUpstreamUpdates(practiceId);
    expect(updates).toHaveLength(1);
    expect(updates[0].latestVersion).toBe(2);
    // 🔴 Not automatic. §5.5: "Everything else is the practice's choice."
    expect(updates[0].autoMergeReason).toBeNull();
    expect(updates[0].changeNote).toBe("Am adăugat un câmp opțional.");
  });

  it("🔴 applyMandatedMerge REFUSES an ordinary update", async () => {
    // The safeguard that makes the whole design safe: no caller can assert the
    // category. The function re-derives it and refuses.
    const result = await applyMandatedMerge({
      practiceId,
      practiceTemplateId: forkId,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("cabinetul alege");
  });

  it("acknowledging stops the asking, without merging anything", async () => {
    await acknowledgeUpstream({ practiceId, practiceTemplateId: forkId, version: 2 });
    expect(await listUpstreamUpdates(practiceId)).toEqual([]);

    // And the practice's own schema is untouched — this is "we looked, we're
    // staying", not "we merged".
    const [ver] = await db1
      .select({ schema: formTemplateVersions.schema })
      .from(formTemplateVersions)
      .where(eq(formTemplateVersions.templateId, forkId));
    expect((ver.schema as typeof V1).fields.map((f) => f.key)).toEqual([
      "motiv",
      "acord_date",
      "diagnostic",
    ]);
  });

  // -------------------------------------------------------------------------
  // §5.5's two exceptions
  // -------------------------------------------------------------------------

  it("🔴 a MANDATED consent update auto-merges, and is logged", async () => {
    await savePlatformTemplate({
      key: starterKey,
      kind: "consent",
      name: "Consimțământ platformă",
      schema: {
        ...V1,
        fields: V1.fields.map((f) =>
          f.key === "acord_date"
            ? { ...f, label: "Text obligatoriu actualizat prin lege" }
            : f,
        ),
      },
      mandatedChange: true,
      changeNote: "Actualizare impusă de lege.",
    });

    const updates = await listUpstreamUpdates(practiceId);
    expect(updates[0].autoMergeReason).toBe("mandated_consent");

    const merged = await applyMandatedMerge({
      practiceId,
      practiceTemplateId: forkId,
    });
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.reason).toBe("mandated_consent");

    // A NEW version, not an edit of the published one: published versions are
    // immutable (FR-004) and a note already filled must keep rendering against
    // the schema it was filled under.
    const versions = await db1
      .select({ version: formTemplateVersions.version, schema: formTemplateVersions.schema })
      .from(formTemplateVersions)
      .where(eq(formTemplateVersions.templateId, forkId));
    expect(versions).toHaveLength(2);
    const latest = versions.find((v) => v.version === 2)!;
    const acord = (latest.schema as typeof V1).fields.find((f) => f.key === "acord_date");
    expect(acord?.label).toBe("Text obligatoriu actualizat prin lege");

    // 🔴 Logged, with the previous schema. An unasked change that leaves no
    // trace and an unasked change that never happened are otherwise the same
    // observable state.
    const log = await listMergeLog(practiceId);
    expect(log).toHaveLength(1);
    expect(log[0].reason).toBe("mandated_consent");
    expect(log[0].fromVersion).toBe(1);
    expect(log[0].toVersion).toBe(2);
    expect(log[0].changeNote).toBe("Actualizare impusă de lege.");
    const previous = log[0].previousSchema as typeof V1;
    expect(
      previous.fields.find((f) => f.key === "acord_date")?.label,
    ).toBe("Sunt de acord cu prelucrarea datelor");
  });

  it("🔴 an automatic merge PRESERVES the fields the fork added", async () => {
    // §5.3 lets a practice add fields. A merge that replaced the schema
    // wholesale would silently delete them, turning a safety correction into
    // data loss.
    const localId = await forkStarter(
      {
        ...V1,
        fields: [
          ...V1.fields,
          { key: "camp_local", label: "Câmpul cabinetului", type: "text", required: false },
        ],
      },
    );

    await savePlatformTemplate({
      key: starterKey,
      kind: "consent",
      name: "Consimțământ platformă",
      schema: {
        ...V1,
        fields: V1.fields.map((f) =>
          f.key === "acord_date" ? { ...f, label: "A doua actualizare legală" } : f,
        ),
      },
      mandatedChange: true,
    });

    const merged = await applyMandatedMerge({
      practiceId,
      practiceTemplateId: localId,
    });
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;

    const [latest] = await db1
      .select({ schema: formTemplateVersions.schema })
      .from(formTemplateVersions)
      .where(
        sql`${formTemplateVersions.templateId} = ${localId}
            AND ${formTemplateVersions.version} = ${merged.version}`,
      );
    const keys = (latest.schema as typeof V1).fields.map((f) => f.key);
    // Upstream's fields, PLUS the practice's own.
    expect(keys).toContain("acord_date");
    expect(keys).toContain("camp_local");
  });

  it("a safety-type CORRECTION auto-merges without an operator flag", async () => {
    // §5.5's second category — the one that IS computable, unlike a claim
    // about the law.
    const plainId = await forkStarter(
      {
        ...V1,
        fields: [
          V1.fields[0],
          V1.fields[1],
          // No safetyType: this is what the correction fixes.
          { key: "diagnostic", label: "Diagnostic", type: "text", required: true },
        ],
      },
    );

    await savePlatformTemplate({
      key: starterKey,
      kind: "consent",
      name: "Consimțământ platformă",
      schema: V1, // diagnostic regains safetyType: icd10
      // Deliberately NOT flagged mandated — the correction must be detected.
    });

    const updates = await listUpstreamUpdates(practiceId);
    const mine = updates.find((u) => u.practiceTemplateId === plainId);
    expect(mine?.autoMergeReason).toBe("safety_type_correction");

    const merged = await applyMandatedMerge({
      practiceId,
      practiceTemplateId: plainId,
    });
    expect(merged.ok).toBe(true);
    if (!merged.ok) return;
    expect(merged.reason).toBe("safety_type_correction");
  });

  // -------------------------------------------------------------------------
  // 🔴 R4 — the property W8 was not allowed to destroy
  // -------------------------------------------------------------------------

  it("🔴 R4: an ordinary platform edit changes NOTHING in a practice's template", async () => {
    const isolatedId = await forkStarter(V1);
    const before = await db1
      .select({ version: formTemplateVersions.version, schema: formTemplateVersions.schema })
      .from(formTemplateVersions)
      .where(eq(formTemplateVersions.templateId, isolatedId));

    await savePlatformTemplate({
      key: starterKey,
      kind: "consent",
      name: "Consimțământ platformă (rescris complet)",
      schema: {
        title: "Cu totul altceva",
        locale: "ro",
        fields: [{ key: "altul", label: "Alt câmp", type: "text", required: false }],
      },
      changeNote: "Rescriere completă.",
    });

    const after = await db1
      .select({ version: formTemplateVersions.version, schema: formTemplateVersions.schema })
      .from(formTemplateVersions)
      .where(eq(formTemplateVersions.templateId, isolatedId));

    // Byte-identical. The practice is NOTIFIED and nothing else — which is the
    // snapshot-on-copy property the audit warned W8 could remove.
    expect(after).toEqual(before);

    const updates = await listUpstreamUpdates(practiceId);
    const mine = updates.find((u) => u.practiceTemplateId === isolatedId);
    expect(mine).toBeDefined();
    expect(mine!.autoMergeReason).toBeNull();
  });

  it("a deactivated platform row stops notifying — the fork keeps its snapshot", async () => {
    // The 0041 kill-switch, which makes hiding a starter deliberate. A fork
    // whose origin is withdrawn is not stale; it is on its own, which is
    // exactly what snapshot-on-copy promises.
    await db1
      .update(platformFormTemplates)
      .set({ active: false })
      .where(eq(platformFormTemplates.key, starterKey));

    expect(await listUpstreamUpdates(practiceId)).toEqual([]);

    await db1
      .update(platformFormTemplates)
      .set({ active: true })
      .where(eq(platformFormTemplates.key, starterKey));
  });

  // -------------------------------------------------------------------------
  // 🔴 Tenancy — the defect the UI work uncovered
  // -------------------------------------------------------------------------

  it("🔴 acknowledgeUpstream cannot touch another practice's template", async () => {
    // The original signature took only { practiceTemplateId, version } — no
    // tenancy at all. tier1 has RLS but is not force-scoped and the worker role
    // sees every row, so any caller could have silently marked another
    // practice's mandated consent update as "seen" and stopped them being told.
    //
    // Nothing exploited it because nothing called the function until the UI.
    const [other] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_forkx_${randomUUID().slice(0, 10)}`,
        name: "Alt cabinet",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });

    const victim = await forkStarter(V1);
    await savePlatformTemplate({
      key: starterKey,
      kind: "consent",
      name: "Consimțământ platformă",
      schema: { ...V1, fields: [...V1.fields, { key: "z", label: "Z", type: "text", required: false }] },
      changeNote: "O schimbare oarecare.",
    });

    // The victim has a pending update…
    const before = await listUpstreamUpdates(practiceId);
    expect(before.some((u) => u.practiceTemplateId === victim)).toBe(true);

    // …and the other practice cannot acknowledge it away.
    const refused = await acknowledgeUpstream({
      practiceId: other.id,
      practiceTemplateId: victim,
      version: 99,
    });
    expect(refused.ok).toBe(false);

    const after = await listUpstreamUpdates(practiceId);
    expect(after.some((u) => u.practiceTemplateId === victim)).toBe(true);

    // The owner still can.
    const allowed = await acknowledgeUpstream({
      practiceId,
      practiceTemplateId: victim,
      version: before.find((u) => u.practiceTemplateId === victim)!.latestVersion,
    });
    expect(allowed.ok).toBe(true);
  });

  it("🔴 applyMandatedMerge refuses across practices too", async () => {
    const [other] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_forky_${randomUUID().slice(0, 10)}`,
        name: "Al treilea",
        specialty: "cardiologie",
      })
      .returning({ id: practices.id });

    const mine = await forkStarter(V1);
    await savePlatformTemplate({
      key: starterKey,
      kind: "consent",
      name: "Consimțământ platformă",
      schema: {
        ...V1,
        fields: V1.fields.map((f) =>
          f.key === "acord_date" ? { ...f, label: "Text impus prin lege" } : f,
        ),
      },
      mandatedChange: true,
    });

    // A genuinely mandated update — but not this caller's template.
    const refused = await applyMandatedMerge({
      practiceId: other.id,
      practiceTemplateId: mine,
    });
    expect(refused.ok).toBe(false);

    const allowed = await applyMandatedMerge({
      practiceId,
      practiceTemplateId: mine,
    });
    expect(allowed.ok).toBe(true);
  });
});
