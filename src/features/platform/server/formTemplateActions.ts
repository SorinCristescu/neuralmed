"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { FORM_KINDS } from "@/features/forms/guard";
import { DOCUMENT_KINDS } from "@/features/documents/kinds";
import {
  createPlatformTemplate,
  listPlatformTemplates,
  publishPlatformDraft,
  savePlatformDraft,
  savePlatformTemplate,
  seedFromStarters,
  setPlatformTemplateActive,
  type PlatformTemplateRow,
} from "@/features/platform/server/formTemplates";
import { rolloutIfAppliesToAll, setAppliesToAll } from "@/features/platform/server/rollout";
import { getPlatformContext } from "@/lib/auth/platform-context";
import { logPlatformAction } from "@/lib/db/audit/log";

// Platform-default template actions (W2). Reads for anyone with the
// databases surface; WRITES are superAdmin-only — this is the content every
// new practice copies, a curation responsibility, not a role perk.

async function requireSuperAdmin(): Promise<boolean> {
  const ctx = await getPlatformContext();
  return !!ctx?.isSuperAdmin;
}

export async function getPlatformTemplates(): Promise<
  PlatformTemplateRow[] | null
> {
  const ctx = await getPlatformContext();
  if (!ctx) return null;
  return listPlatformTemplates();
}

const saveSchema = z.object({
  key: z.string().min(2).max(64),
  kind: z.enum(FORM_KINDS),
  name: z.string().trim().min(2).max(160),
  // The schema arrives as a JSON string from the operator editor.
  schemaJson: z.string().min(2).max(200_000),
  // tier1.specialty.code (W6, 0066). Empty string from an unset <select>
  // means "no specialty", which is the honest value for consents and intakes.
  // The FK on the column is what rejects a code that does not exist — this
  // layer deliberately does not re-list the catalogue to check.
  specialty: z.string().trim().max(64).optional(),
  // 🔴 W8 / §5.5. An operator CLAIM that this version is legally mandated,
  // which makes it auto-merge into every practice fork without asking. Not
  // inferable from a diff — no comparison of two schemas can tell a mandated
  // wording change from an editorial one — so it is stated, never derived.
  mandatedChange: z.boolean().optional(),
  changeNote: z.string().trim().max(2_000).optional(),
});

export async function saveDefaultTemplate(input: z.infer<typeof saveSchema>) {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false as const, message: "Date invalide." };
  }
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Doar superAdmin editează șabloanele implicite." };
  }
  let schema: unknown;
  try {
    schema = JSON.parse(parsed.data.schemaJson);
  } catch {
    return { ok: false as const, message: "Schema nu este JSON valid." };
  }
  const result = await savePlatformTemplate({
    key: parsed.data.key,
    kind: parsed.data.kind,
    name: parsed.data.name,
    schema,
    specialty: parsed.data.specialty || null,
    mandatedChange: parsed.data.mandatedChange ?? false,
    changeNote: parsed.data.changeNote || null,
  });
  if (!result.ok) {
    return {
      ok: false as const,
      message:
        result.message +
        (result.issues?.length
          ? ` (${result.issues
              .slice(0, 3)
              .map((i) => i.message)
              .join("; ")})`
          : ""),
    };
  }
  await rolloutIfAppliesToAll({ id: result.id }).catch((err) =>
    console.error("[rollout] after save:", err instanceof Error ? err.message : err),
  );
  revalidatePath("/platform/databases");
  return { ok: true as const, id: result.id };
}

const activeSchema = z.object({ id: z.uuid(), active: z.boolean() });

export async function setDefaultTemplateActive(
  input: z.infer<typeof activeSchema>,
) {
  const parsed = activeSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Doar superAdmin editează șabloanele implicite." };
  }
  await setPlatformTemplateActive(parsed.data);
  revalidatePath("/platform/databases");
  return { ok: true as const };
}

const appliesSchema = z.object({ id: z.uuid(), appliesToAll: z.boolean() });

/** «Activ în toate cabinetele»: on rolls the template out to every cabinet now. */
export async function setDefaultTemplateAppliesToAll(input: z.infer<typeof appliesSchema>) {
  const parsed = appliesSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  const ctx = await getPlatformContext();
  if (!ctx?.isSuperAdmin) {
    return { ok: false as const, message: "Doar superAdmin editează șabloanele implicite." };
  }
  const report = await setAppliesToAll(parsed.data);
  await logPlatformAction({
    actorClerkId: ctx.clerkUserId,
    action: "form_template_rollout.write",
    resourceType: "platform_form_template",
    resourceId: parsed.data.id,
  });
  revalidatePath("/platform/templates");
  revalidatePath("/platform/databases");
  return { ok: true as const, report };
}

export async function importStarterTemplates() {
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Doar superAdmin editează șabloanele implicite." };
  }
  const result = await seedFromStarters();
  revalidatePath("/platform/databases");
  return { ok: true as const, imported: result.imported };
}

// ── Visual builder (0081) ──────────────────────────────────────────────────
// Same superAdmin floor as the JSON editor: these templates are the content
// every practice copies.

const createSchema = z.object({
  key: z.string().min(2).max(64),
  kind: z.enum(FORM_KINDS),
  name: z.string().trim().min(2).max(160),
  documentKind: z.enum(DOCUMENT_KINDS).optional(),
});

export async function createPlatformTemplateAction(
  input: z.infer<typeof createSchema>,
) {
  const parsed = createSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Doar superAdmin creează șabloane." };
  }
  if (parsed.data.kind === "medical_document" && !parsed.data.documentKind) {
    return { ok: false as const, message: "Alegeți tipul documentului." };
  }
  const result = await createPlatformTemplate(parsed.data);
  if (result.ok) revalidatePath("/platform/templates");
  return result;
}

const draftSchema = z.object({ id: z.uuid(), schema: z.unknown() });

export async function savePlatformDraftAction(input: z.infer<typeof draftSchema>) {
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Doar superAdmin editează șabloanele." };
  }
  return savePlatformDraft(parsed.data);
}

const publishSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(2).max(160),
  mandatedChange: z.boolean().optional(),
  changeNote: z.string().trim().max(2_000).optional(),
});

export async function publishPlatformDraftAction(
  input: z.infer<typeof publishSchema>,
) {
  const parsed = publishSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, message: "Date invalide." };
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Doar superAdmin publică șabloanele." };
  }
  const result = await publishPlatformDraft(parsed.data);
  if (result.ok) {
    // A template every cabinet gets follows its new version at once.
    await rolloutIfAppliesToAll({ id: parsed.data.id }).catch((err) =>
      console.error("[rollout] after publish:", err instanceof Error ? err.message : err),
    );
    revalidatePath("/platform/templates");
    revalidatePath("/platform/databases");
  }
  return result;
}
