import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  archiveTemplateForContext,
  restoreTemplateForContext,
  validateAssignableTemplate,
} from "@/features/forms/server/archive";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import {
  formTemplates,
  practices,
  visitTypes,
} from "@/lib/db/tier1/schema";
import { eq } from "drizzle-orm";

// TASK-077 — PRD § Edge Cases (Forms): "Template archived while assigned to
// a visit type → block archive until visit type reassigned", plus the flip
// side: an archived template cannot be (re)assigned.

let practiceId = "";
let noteTemplateId = "";
let intakeTemplateId = "";
let visitTypeId = "";

const admin = (): PracticeContext => ({
  practiceId,
  memberId: randomUUID(),
  isAdmin: true,
  clinicalRole: "physician",
});

describe("forms archive guard", () => {
  it("seeds practice, templates, and a visit type using them", async () => {
    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_${randomUUID().slice(0, 12)}`,
        name: "Cabinet Test Arhivare",
        specialty: "general",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    const [note] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "clinical_note",
        name: "Notă de arhivat",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    noteTemplateId = note.id;

    const [intake] = await db1
      .insert(formTemplates)
      .values({
        practiceId,
        kind: "previsit_intake",
        name: "Intake de arhivat",
        status: "active",
        currentVersion: 1,
      })
      .returning({ id: formTemplates.id });
    intakeTemplateId = intake.id;

    const [vt] = await db1
      .insert(visitTypes)
      .values({
        practiceId,
        name: "Consultație arhivare",
        specialty: "general",
        noteTemplateId,
        intakeTemplateId,
      })
      .returning({ id: visitTypes.id });
    visitTypeId = vt.id;
    expect(practiceId && noteTemplateId && visitTypeId).toBeTruthy();
  });

  it("BLOCKS archiving a template a visit type still uses — names the blocker", async () => {
    const asNote = await archiveTemplateForContext(admin(), {
      templateId: noteTemplateId,
    });
    expect(asNote.ok).toBe(false);
    if (!asNote.ok) {
      expect(asNote.error.code).toBe("CONFLICT");
      expect(asNote.error.message).toContain("Consultație arhivare");
    }

    // The intake slot blocks too, not just the note slot.
    const asIntake = await archiveTemplateForContext(admin(), {
      templateId: intakeTemplateId,
    });
    expect(asIntake.ok).toBe(false);

    const [row] = await db1
      .select({ status: formTemplates.status })
      .from(formTemplates)
      .where(eq(formTemplates.id, noteTemplateId));
    expect(row.status).toBe("active");
  });

  it("after reassignment, archive succeeds and is idempotent", async () => {
    await db1
      .update(visitTypes)
      .set({ noteTemplateId: null, intakeTemplateId: null })
      .where(eq(visitTypes.id, visitTypeId));

    const result = await archiveTemplateForContext(admin(), {
      templateId: noteTemplateId,
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.alreadyArchived).toBe(false);

    const again = await archiveTemplateForContext(admin(), {
      templateId: noteTemplateId,
    });
    expect(again.ok).toBe(true);
    if (again.ok) expect(again.alreadyArchived).toBe(true);

    const [row] = await db1
      .select({ status: formTemplates.status })
      .from(formTemplates)
      .where(eq(formTemplates.id, noteTemplateId));
    expect(row.status).toBe("archived");
  });

  it("an archived template is no longer assignable; an active one is", async () => {
    const archived = await validateAssignableTemplate(practiceId, {
      templateId: noteTemplateId,
      kind: "clinical_note",
    });
    expect(archived.ok).toBe(false);
    if (!archived.ok) expect(archived.message).toContain("arhivat");

    const active = await validateAssignableTemplate(practiceId, {
      templateId: intakeTemplateId,
      kind: "previsit_intake",
    });
    expect(active.ok).toBe(true);

    // Kind mismatch and foreign templates are refused identically.
    const wrongKind = await validateAssignableTemplate(practiceId, {
      templateId: intakeTemplateId,
      kind: "clinical_note",
    });
    expect(wrongKind.ok).toBe(false);
  });

  it("a foreign practice cannot archive this practice's template", async () => {
    const foreign: PracticeContext = {
      practiceId: randomUUID(),
      memberId: randomUUID(),
      isAdmin: true,
      clinicalRole: "physician",
    };
    const result = await archiveTemplateForContext(foreign, {
      templateId: intakeTemplateId,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GONE");
  });

  it("«Restaurează» brings an archived form back active, and a never-published one as a draft", async () => {
    const result = await restoreTemplateForContext(admin(), { templateId: noteTemplateId });
    expect(result).toMatchObject({ ok: true, status: "active", alreadyLive: false });
    const [row] = await db1
      .select({ status: formTemplates.status })
      .from(formTemplates)
      .where(eq(formTemplates.id, noteTemplateId));
    expect(row.status).toBe("active");

    const again = await restoreTemplateForContext(admin(), { templateId: noteTemplateId });
    expect(again).toMatchObject({ ok: true, alreadyLive: true });

    const [draft] = await db1
      .insert(formTemplates)
      .values({ practiceId, kind: "followup", name: "Follow-up nepublicat", status: "archived", currentVersion: 0 })
      .returning({ id: formTemplates.id });
    expect(await restoreTemplateForContext(admin(), { templateId: draft.id })).toMatchObject({
      ok: true,
      status: "draft",
    });
  });

  it("«Restaurează» opens the cabinet's new copy of the same platform form instead", async () => {
    const key = `restore_${randomUUID().slice(0, 8)}`;
    const [old] = await db1
      .insert(formTemplates)
      .values({ practiceId, kind: "consent", name: "Consimțământ vechi", status: "archived", currentVersion: 1, sourceStarterKey: key })
      .returning({ id: formTemplates.id });
    const [fresh] = await db1
      .insert(formTemplates)
      .values({ practiceId, kind: "consent", name: "Consimțământ nou", status: "active", currentVersion: 1, sourceStarterKey: key })
      .returning({ id: formTemplates.id });

    const result = await restoreTemplateForContext(admin(), { templateId: old.id });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("CONFLICT");
      expect(result.error.existingTemplateId).toBe(fresh.id);
    }
    const [row] = await db1
      .select({ status: formTemplates.status })
      .from(formTemplates)
      .where(eq(formTemplates.id, old.id));
    expect(row.status).toBe("archived");
  });

  it("a foreign practice cannot restore this practice's template", async () => {
    await archiveTemplateForContext(admin(), { templateId: noteTemplateId });
    const foreign: PracticeContext = {
      practiceId: randomUUID(),
      memberId: randomUUID(),
      isAdmin: true,
      clinicalRole: "physician",
    };
    const result = await restoreTemplateForContext(foreign, { templateId: noteTemplateId });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GONE");
  });
});
