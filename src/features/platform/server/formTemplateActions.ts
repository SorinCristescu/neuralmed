"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { FORM_KINDS } from "@/features/forms/guard";
import {
  listPlatformTemplates,
  savePlatformTemplate,
  seedFromStarters,
  setPlatformTemplateActive,
  type PlatformTemplateRow,
} from "@/features/platform/server/formTemplates";
import { getPlatformContext } from "@/lib/auth/platform-context";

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

export async function importStarterTemplates() {
  if (!(await requireSuperAdmin())) {
    return { ok: false as const, message: "Doar superAdmin editează șabloanele implicite." };
  }
  const result = await seedFromStarters();
  revalidatePath("/platform/databases");
  return { ok: true as const, imported: result.imported };
}
