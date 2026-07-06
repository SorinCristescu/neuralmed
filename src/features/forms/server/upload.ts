"use server";

import { eq } from "drizzle-orm";
import { z } from "zod";

import { canManageKind, FORM_KINDS } from "@/features/forms/guard";
import {
  sniffDocumentType,
  SNIFFED_CONTENT_TYPES,
  SNIFFED_EXTENSIONS,
} from "@/features/forms/sniff";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { formTemplates } from "@/lib/db/tier1/schema";
import { FORM_UPLOADS_BUCKET, storageAdmin } from "@/lib/storage/client";
import { inngest } from "@/inngest/client";

// Document upload for AI form drafting (TASK-021, PRD § API — forms.
// uploadSourceDocument / draftFromUpload, FR-002). Files land in the
// PRIVATE form-uploads bucket under {practiceId}/{uuid}.{ext} — the path
// prefix IS the tenancy check on later reads. Client MIME is ignored;
// magic bytes decide. The Inngest event carries IDs only.

export type UploadErrorCode = "FORBIDDEN" | "VALIDATION" | "GONE" | "UNAVAILABLE";
export type UploadFailure = {
  ok: false;
  error: { code: UploadErrorCode; message: string };
};

function fail(code: UploadErrorCode, message: string): UploadFailure {
  return { ok: false, error: { code, message } };
}

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB, mirrored by the bucket limit

function canUpload(role: Parameters<typeof canManageKind>[0]) {
  // Anyone who can manage at least one template kind may stage a document;
  // draftFromUpload re-checks the specific kind.
  return FORM_KINDS.some((kind) => canManageKind(role, kind));
}

// forms.uploadSourceDocument({ file }) → { uploadId }
export async function uploadSourceDocument(formData: FormData) {
  const ctx = await getPracticeContext();
  if (!canUpload(ctx.memberRole)) {
    return fail("FORBIDDEN", "Rolul dumneavoastră nu poate importa formulare.");
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return fail("VALIDATION", "Niciun fișier primit.");
  }
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    return fail("VALIDATION", "Fișierul trebuie să aibă între 1 octet și 10 MB.");
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffDocumentType(bytes);
  if (!sniffed) {
    return fail(
      "VALIDATION",
      "Doar documente PDF sau Word (.pdf, .docx, .doc) sunt acceptate.",
    );
  }

  const uploadId = `${ctx.practiceId}/${crypto.randomUUID()}.${SNIFFED_EXTENSIONS[sniffed]}`;
  const { error } = await storageAdmin.storage
    .from(FORM_UPLOADS_BUCKET)
    .upload(uploadId, bytes, {
      contentType: SNIFFED_CONTENT_TYPES[sniffed],
      upsert: false,
    });
  if (error) {
    return fail("UNAVAILABLE", "Încărcarea a eșuat — încercați din nou.");
  }

  return { ok: true as const, data: { uploadId } };
}

// forms.draftFromUpload({ uploadId, kind }) → { templateId }. Creates the
// ai_upload draft template shell and fires form.upload.ready; the Inngest
// job (TASK-023) parses + drafts into it.
const draftSchema = z.object({
  uploadId: z.string().min(1).max(200),
  kind: z.enum(FORM_KINDS),
  name: z.string().trim().min(1).max(160).optional(),
});

export async function draftFromUpload(params: z.infer<typeof draftSchema>) {
  const parsed = draftSchema.safeParse(params);
  if (!parsed.success) return fail("VALIDATION", "Parametri invalizi.");

  const ctx = await getPracticeContext();
  if (!canManageKind(ctx.memberRole, parsed.data.kind)) {
    return fail("FORBIDDEN", "Rolul dumneavoastră nu poate administra acest tip de formular.");
  }
  // Tenancy: an upload id must live under the caller's own practice prefix.
  if (!parsed.data.uploadId.startsWith(`${ctx.practiceId}/`)) {
    return fail("GONE", "Documentul încărcat nu există.");
  }

  const [template] = await db1
    .insert(formTemplates)
    .values({
      practiceId: ctx.practiceId,
      kind: parsed.data.kind,
      name: parsed.data.name ?? "Formular importat din document",
      source: "ai_upload",
    })
    .returning({ id: formTemplates.id });

  try {
    await inngest.send({
      name: "form.upload.ready",
      data: {
        uploadId: parsed.data.uploadId, // storage path — an opaque id, no PHI
        templateId: template.id,
        practiceId: ctx.practiceId,
        memberId: ctx.memberId,
        kind: parsed.data.kind,
      },
    });
  } catch {
    // No event → the draft job will never run; don't leave a dead shell.
    await db1.delete(formTemplates).where(eq(formTemplates.id, template.id));
    return fail(
      "UNAVAILABLE",
      "Serviciul de procesare nu răspunde — încercați din nou în câteva minute.",
    );
  }

  return { ok: true as const, data: { templateId: template.id } };
}
