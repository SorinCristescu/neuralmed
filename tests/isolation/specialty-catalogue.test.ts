import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";

import { validateForPublish } from "@/features/forms/schema";
import { PRIORITY_SPECIALTIES } from "@/features/forms/starters/specialties";
import {
  listStarterCatalogue,
  resolveStarter,
  savePlatformTemplate,
} from "@/features/platform/server/formTemplates";
import { db1 } from "@/lib/db/tier1/client";
import { platformFormTemplates, specialty } from "@/lib/db/tier1/schema";

// W6 (spec Phase E) against the live DB: the specialty binding survives the
// platform-overrides-code merge, and it ORDERS the catalogue without ever
// filtering it.
//
// ⚠️ THE FILTER-VS-ORDER DISTINCTION IS THE POINT OF THIS FILE. §6 of the spec
// says a specialty drives which templates are OFFERED, never which are
// allowed. An implementation that filtered would look correct in the UI and be
// a permission check nobody documented — a cardiologist with an echocardiography
// competence would silently lose access to templates they are entitled to use.
// The last two tests exist so that regression fails loudly.

const customKey = `test_spec_${randomUUID().slice(0, 8).replaceAll("-", "")}`;

const VALID_SCHEMA = {
  title: "Șablon test specialitate",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motivul vizitei", type: "textarea", required: true },
  ],
};

afterAll(async () => {
  await db1
    .delete(platformFormTemplates)
    .where(eq(platformFormTemplates.key, customKey));
});

describe("W6 specialty catalogue", () => {
  it("the W1 catalogue actually contains every specialty a template binds to", async () => {
    // The unit suite checks the bindings against the SEED FILE. This checks
    // them against the seeded DATABASE, which is what the FK on
    // platform_form_templates.specialty will enforce at write time.
    const rows = await db1.select({ code: specialty.code }).from(specialty);
    const codes = new Set(rows.map((r) => r.code));
    for (const code of PRIORITY_SPECIALTIES) {
      expect(codes.has(code), `tier1.specialty is missing "${code}"`).toBe(true);
    }
  });

  it("every specialty starter resolves and is publishable", async () => {
    // resolveStarter is what createFromStarter calls. A template that resolves
    // but fails the publish gate would land as an un-publishable draft in the
    // practice's builder — visible only when a physician tried to publish it.
    for (const code of PRIORITY_SPECIALTIES) {
      const starter = await resolveStarter(`${code}_clinical_note`);
      expect(starter, code).not.toBeNull();
      expect(starter!.kind).toBe("clinical_note");
      expect(validateForPublish(starter!.schema).ok, code).toBe(true);
    }
    const generic = await resolveStarter("generic_clinical_note");
    expect(generic).not.toBeNull();
  });

  it("orders a physician's own specialty first", async () => {
    const list = await listStarterCatalogue("neurologie");
    expect(list.length).toBeGreaterThan(10);
    expect(list[0].specialty).toBe("neurologie");
    // Ordering only — everything else is still there, behind it.
    expect(list.some((o) => o.specialty === "pediatrie")).toBe(true);
    expect(list.some((o) => o.specialty === null)).toBe(true);
  });

  it("returns the SAME SET regardless of specialty — nothing is hidden", async () => {
    const neuro = await listStarterCatalogue("neurologie");
    const paeds = await listStarterCatalogue("pediatrie");
    const none = await listStarterCatalogue(null);
    const keys = (l: { key: string }[]) => [...l.map((o) => o.key)].sort();
    expect(keys(neuro)).toEqual(keys(none));
    expect(keys(paeds)).toEqual(keys(none));
    // ...and the ORDER genuinely differs, so the test above is not vacuous.
    expect(neuro[0].key).not.toBe(paeds[0].key);
  });

  it("a platform-authored template carries its own specialty", async () => {
    // The case the registry cannot cover (0066): a key with no code fallback.
    const saved = await savePlatformTemplate({
      key: customKey,
      kind: "clinical_note",
      name: "Notă test specialitate",
      schema: VALID_SCHEMA,
      specialty: "reumatologie",
    });
    expect(saved.ok).toBe(true);

    const list = await listStarterCatalogue("reumatologie");
    const mine = list.find((o) => o.key === customKey);
    expect(mine?.specialty).toBe("reumatologie");
    expect(list[0].key).toBe(customKey); // only rheumatology template → first
  });

  it("a platform override does not strip a code starter's specialty", async () => {
    // Overriding `cardiologie_clinical_note`'s SCHEMA must not silently drop
    // the template out of the cardiology group — the operator edited the
    // fields, not the specialty.
    const key = "cardiologie_clinical_note";
    await savePlatformTemplate({
      key,
      kind: "clinical_note",
      name: "Notă cardiologie (editată de platformă)",
      schema: VALID_SCHEMA,
      // deliberately omitted
    });
    try {
      const list = await listStarterCatalogue("cardiologie");
      const overridden = list.find((o) => o.key === key);
      expect(overridden?.name).toBe("Notă cardiologie (editată de platformă)");
      expect(overridden?.specialty).toBe("cardiologie");
    } finally {
      await db1
        .delete(platformFormTemplates)
        .where(eq(platformFormTemplates.key, key));
    }
  });
});
