import "server-only";

import { DEMO_BLUEPRINT_PREFIX } from "@/lib/demo/storage";

import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";

import {
  LAB_DOC_CONTENT_TYPES,
  LAB_DOC_EXTENSIONS,
  sniffLabDocType,
} from "@/features/lab/sniff";
import type { PracticeContext } from "@/lib/auth/context";
import { runWithAuditedPracticeContext } from "@/lib/db/session";
import {
  ensureLabDocsBucket,
  LAB_DOCS_BUCKET,
  storageAdmin,
} from "@/lib/storage/client";

// Lab documents (0056): a scanned/photographed lab report attached to the
// patient record. Bytes live in the private lab-documents bucket; THIS module
// is the only path to them, and every step resolves through the RLS-guarded
// tier2.lab_documents metadata row under the caller's audited context — no
// row, no path, no blob.
//
// The blob store is an injectable seam (the push-sender pattern): isolation
// tests exercise the DB scoping with an in-memory store, no Supabase creds.

export const MAX_LAB_DOC_BYTES = 10 * 1024 * 1024; // 10 MB, like form uploads

export type DocStore = {
  upload(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  download(path: string): Promise<Uint8Array>;
  remove(path: string): Promise<void>;
};

const supabaseStore: DocStore = {
  async upload(path, bytes, contentType) {
    await ensureLabDocsBucket();
    const { error } = await storageAdmin.storage
      .from(LAB_DOCS_BUCKET)
      .upload(path, bytes, { contentType, upsert: false });
    if (error) throw new Error(`lab-doc upload failed: ${error.message}`);
  },
  async download(path) {
    const { data, error } = await storageAdmin.storage
      .from(LAB_DOCS_BUCKET)
      .download(path);
    if (error || !data) {
      throw new Error(`lab-doc download failed: ${error?.message ?? "no data"}`);
    }
    return new Uint8Array(await data.arrayBuffer());
  },
  async remove(path) {
    const { error } = await storageAdmin.storage
      .from(LAB_DOCS_BUCKET)
      .remove([path]);
    if (error) throw new Error(`lab-doc remove failed: ${error.message}`);
  },
};

export type LabDocumentView = {
  id: string;
  fileName: string;
  contentType: string;
  byteSize: number;
  createdAt: string;
};

export type LabDocFailure = {
  ok: false;
  error: { code: "VALIDATION" | "GONE"; message: string };
};

export async function uploadLabDocumentForContext(
  ctx: PracticeContext,
  input: { patientId: string; fileName: string; bytes: Uint8Array },
  store: DocStore = supabaseStore,
): Promise<{ ok: true; document: LabDocumentView } | LabDocFailure> {
  if (input.bytes.length === 0 || input.bytes.length > MAX_LAB_DOC_BYTES) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: "Fișierul trebuie să aibă între 1 octet și 10 MB.",
      },
    };
  }
  // Magic bytes decide the type; the client's MIME and extension are ignored.
  const sniffed = sniffLabDocType(input.bytes);
  if (!sniffed) {
    return {
      ok: false,
      error: {
        code: "VALIDATION",
        message: "Se acceptă doar PDF sau imagini (JPEG, PNG, WebP).",
      },
    };
  }
  const contentType = LAB_DOC_CONTENT_TYPES[sniffed];

  const documentId = randomUUID();
  const storagePath = `${ctx.practiceId}/${input.patientId}/${documentId}.${LAB_DOC_EXTENSIONS[sniffed]}`;
  // Display name only — never used as a path. Trimmed hard so a hostile
  // filename cannot smuggle markup or grow unbounded.
  const fileName =
    input.fileName.replace(/[\r\n"<>]/g, "").trim().slice(0, 200) ||
    `analize.${LAB_DOC_EXTENSIONS[sniffed]}`;

  // Blob first, row second: a metadata row without bytes would render a
  // broken entry, while an orphan blob under a random UUID is unreachable
  // (nothing resolves paths except through rows) and merely wastes bytes.
  await store.upload(storagePath, input.bytes, contentType);

  const inserted = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_document.write",
      resourceTable: "tier2.lab_documents",
      resourceId: documentId,
      patientId: input.patientId,
    },
    async (tx) =>
      (await tx.execute(sql`
        insert into tier2.lab_documents
          (id, practice_id, patient_id, physician_id, file_name, content_type,
           byte_size, storage_path)
        values (${documentId}, ${ctx.practiceId}, ${input.patientId},
                ${ctx.memberId}, ${fileName}, ${contentType},
                ${input.bytes.length}, ${storagePath})
        returning id, created_at
      `)) as unknown as { id: string; created_at: string | Date }[],
  ).catch(() => []);
  if (inserted.length === 0) {
    // FK to an unknown patient, or RLS refused the caller — same GONE either
    // way, nothing an attacker can distinguish.
    return {
      ok: false,
      error: { code: "GONE", message: "Pacientul nu a fost găsit." },
    };
  }

  return {
    ok: true,
    document: {
      id: documentId,
      fileName,
      contentType,
      byteSize: input.bytes.length,
      createdAt: new Date(inserted[0].created_at).toISOString(),
    },
  };
}

export async function listLabDocumentsForContext(
  ctx: PracticeContext,
  params: { patientId: string },
): Promise<LabDocumentView[]> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_document.read",
      resourceTable: "tier2.lab_documents",
      patientId: params.patientId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select id, file_name, content_type, byte_size, created_at
        from tier2.lab_documents
        where patient_id = ${params.patientId}
        order by created_at desc
        limit 100
      `)) as unknown as {
        id: string;
        file_name: string;
        content_type: string;
        byte_size: number;
        created_at: string | Date;
      }[],
  );
  return rows.map((r) => ({
    id: r.id,
    fileName: r.file_name,
    contentType: r.content_type,
    byteSize: r.byte_size,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

// Delete = the RLS-guarded row first (that is what revokes access — nothing
// resolves storage paths except through rows), then the blob, best-effort: an
// orphaned blob under a random UUID is unreachable and merely wastes bytes,
// while failing the delete over a storage hiccup would leave the doctor with
// a document they cannot remove. Extracted lab_results deliberately survive
// (0057 has no FK): values are clinical record; the file is just their source.
export async function deleteLabDocumentForContext(
  ctx: PracticeContext,
  params: { documentId: string },
  store: DocStore = supabaseStore,
): Promise<{ ok: true } | { ok: false }> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_document.delete",
      resourceTable: "tier2.lab_documents",
      resourceId: params.documentId,
    },
    async (tx) =>
      (await tx.execute(sql`
        delete from tier2.lab_documents
        where id = ${params.documentId}
        returning storage_path
      `)) as unknown as { storage_path: string }[],
  );
  // RLS made a foreign/unknown id delete zero rows — same "not found" either way.
  if (rows.length === 0) return { ok: false };

  try {
    // Demo cabinets share the blueprint files (docs/plans/cabinet-demo.md):
    // deleting the row must never delete a file other cabinets still use.
    if (!rows[0].storage_path.startsWith(`${DEMO_BLUEPRINT_PREFIX}/`)) {
      await store.remove(rows[0].storage_path);
    }
  } catch (err) {
    console.error(
      "[labs] blob removal failed (row deleted, blob orphaned):",
      err instanceof Error ? err.message : err,
    );
  }
  return { ok: true };
}

// Metadata + bytes for the serving route. RLS decides visibility on the row;
// the blob is only reachable through the row's storage_path.
export async function getLabDocumentForContext(
  ctx: PracticeContext,
  params: { documentId: string },
  store: DocStore = supabaseStore,
): Promise<
  | { fileName: string; contentType: string; bytes: Uint8Array; patientId: string }
  | null
> {
  const rows = await runWithAuditedPracticeContext(
    ctx,
    {
      action: "lab_document.read",
      resourceTable: "tier2.lab_documents",
      resourceId: params.documentId,
    },
    async (tx) =>
      (await tx.execute(sql`
        select file_name, content_type, storage_path, patient_id
        from tier2.lab_documents
        where id = ${params.documentId}
      `)) as unknown as {
        file_name: string;
        content_type: string;
        storage_path: string;
        patient_id: string;
      }[],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    fileName: row.file_name,
    contentType: row.content_type,
    patientId: row.patient_id,
    bytes: await store.download(row.storage_path),
  };
}
