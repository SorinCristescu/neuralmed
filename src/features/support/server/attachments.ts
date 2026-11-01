import "server-only";

import { randomUUID } from "node:crypto";

import { and, eq, inArray, isNull, lt } from "drizzle-orm";

import { sniffLabDocType } from "@/features/lab/sniff";
import { SUPPORT_ATTACHMENT_MAX_BYTES, checkAttachments } from "@/features/support/support";
import { db1 } from "@/lib/db/tier1/client";
import { supportAttachments, supportTickets } from "@/lib/db/tier1/schema";
import { storageAdmin } from "@/lib/storage/client";

// Suport screenshots (#226). The browser uploads straight to storage with a
// signed URL (no 4.5 MB function body limit; works from the demo origin with a
// plain fetch), under pending/<clerkUserId>/. On submit the server checks
// each path is the sender's, reads the bytes (PNG or JPEG only, whatever the
// browser claimed), and moves the file to <ticketId>/. Reading goes through
// short signed URLs, after the page has checked the sender may see the
// sesizare.

export const SUPPORT_BUCKET = "support-attachments";
const VIEW_TTL_SECONDS = 600;

let bucketReady = false;
async function ensureSupportBucket(): Promise<void> {
  if (bucketReady) return;
  const { error } = await storageAdmin.storage.createBucket(SUPPORT_BUCKET, { public: false });
  if (error && !/already exists/i.test(error.message)) throw error;
  bucketReady = true;
}

const pendingPrefix = (clerkUserId: string) => `pending/${clerkUserId}/`;
// No slash or dot in the user part: the path cannot leave pending/<user>/.
const PENDING_RE = /^pending\/[A-Za-z0-9_-]+\/[0-9a-f-]{36}$/;

export async function prepareUploads(
  clerkUserId: string,
  files: { mime: string; size: number }[],
): Promise<{ ok: true; uploads: { path: string; signedUrl: string }[] } | { ok: false; message: string }> {
  const problem = checkAttachments(files);
  if (problem) return { ok: false, message: problem };
  await ensureSupportBucket();
  const uploads: { path: string; signedUrl: string }[] = [];
  for (let i = 0; i < files.length; i++) {
    const path = `${pendingPrefix(clerkUserId)}${randomUUID()}`;
    const { data, error } = await storageAdmin.storage.from(SUPPORT_BUCKET).createSignedUploadUrl(path);
    if (error || !data) return { ok: false, message: "Încărcarea nu a putut începe. Încercați din nou." };
    uploads.push({ path, signedUrl: data.signedUrl });
  }
  return { ok: true, uploads };
}

export type VerifiedUpload = { pendingPath: string; mime: "image/png" | "image/jpeg"; ext: "png" | "jpg"; bytes: Uint8Array };

/** The sender's own uploads, read and checked; nothing is attached yet. */
export async function verifyPendingUploads(
  clerkUserId: string,
  paths: string[],
): Promise<{ ok: true; files: VerifiedUpload[] } | { ok: false; message: string }> {
  if (paths.length === 0) return { ok: true, files: [] };
  const problem = checkAttachments(paths.map(() => ({ mime: "image/png", size: 1 })));
  if (problem) return { ok: false, message: problem };
  const files: VerifiedUpload[] = [];
  for (const path of paths) {
    if (!PENDING_RE.test(path) || !path.startsWith(pendingPrefix(clerkUserId))) {
      return { ok: false, message: "O imagine nu a fost încărcată de dumneavoastră." };
    }
    const { data, error } = await storageAdmin.storage.from(SUPPORT_BUCKET).download(path);
    if (error || !data) return { ok: false, message: "O imagine nu s-a încărcat. Atașați-o din nou." };
    const bytes = new Uint8Array(await data.arrayBuffer());
    if (bytes.length === 0 || bytes.length > SUPPORT_ATTACHMENT_MAX_BYTES) {
      return { ok: false, message: "O imagine are cel mult 5 MB." };
    }
    const type = sniffLabDocType(bytes);
    if (type !== "png" && type !== "jpg") return { ok: false, message: "Atașați doar imagini PNG sau JPEG." };
    files.push({ pendingPath: path, mime: type === "png" ? "image/png" : "image/jpeg", ext: type, bytes });
  }
  return { ok: true, files };
}

/** Moves the checked files to the sesizare and records them on its message. */
export async function attachVerifiedUploads(ticketId: string, messageId: string, files: VerifiedUpload[]): Promise<void> {
  for (const f of files) {
    const path = `${ticketId}/${randomUUID()}.${f.ext}`;
    const { error } = await storageAdmin.storage
      .from(SUPPORT_BUCKET)
      .upload(path, new Blob([f.bytes as BlobPart], { type: f.mime }), { contentType: f.mime });
    if (error) throw new Error(`support attachment upload failed: ${error.message}`);
    await db1.insert(supportAttachments).values({ ticketId, messageId, storagePath: path, mime: f.mime, sizeBytes: f.bytes.length });
    await storageAdmin.storage.from(SUPPORT_BUCKET).remove([f.pendingPath]);
  }
}

/** Signed view URLs by attachment id, for attachments the caller may already see. */
export async function signedAttachmentUrls(atts: { id: string; path: string | null }[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const a of atts) {
    if (!a.path) continue;
    const { data } = await storageAdmin.storage.from(SUPPORT_BUCKET).createSignedUrl(a.path, VIEW_TTL_SECONDS);
    if (data?.signedUrl) out[a.id] = data.signedUrl;
  }
  return out;
}

/** The attachments of these messages, by message id (thread reads). */
export async function attachmentsByMessage(messageIds: string[]): Promise<Map<string, { id: string; path: string | null }[]>> {
  const map = new Map<string, { id: string; path: string | null }[]>();
  if (messageIds.length === 0) return map;
  const rows = await db1
    .select({ id: supportAttachments.id, messageId: supportAttachments.messageId, path: supportAttachments.storagePath, purgedAt: supportAttachments.purgedAt })
    .from(supportAttachments)
    .where(inArray(supportAttachments.messageId, messageIds));
  for (const r of rows) {
    const list = map.get(r.messageId) ?? [];
    list.push({ id: r.id, path: r.purgedAt ? null : r.path });
    map.set(r.messageId, list);
  }
  return map;
}

const RETENTION_DAYS = 90;

/**
 * Retention (#229): the screenshots of sesizări closed more than 90 days ago
 * leave storage; their rows stay, marked purged, so the thread says
 * «Captură ștearsă». Production only, nightly (src/inngest).
 */
export async function purgeClosedAttachments(now = new Date()): Promise<{ purged: number }> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 86_400_000);
  const rows = await db1
    .select({ id: supportAttachments.id, path: supportAttachments.storagePath })
    .from(supportAttachments)
    .innerJoin(supportTickets, eq(supportTickets.id, supportAttachments.ticketId))
    .where(
      and(
        isNull(supportAttachments.purgedAt),
        eq(supportTickets.status, "closed"),
        lt(supportTickets.closedAt, cutoff),
      ),
    )
    .limit(500);
  if (rows.length === 0) return { purged: 0 };
  const { error } = await storageAdmin.storage.from(SUPPORT_BUCKET).remove(rows.map((r) => r.path));
  if (error) throw new Error(`support retention: storage remove failed: ${error.message}`);
  await db1
    .update(supportAttachments)
    .set({ purgedAt: now })
    .where(inArray(supportAttachments.id, rows.map((r) => r.id)));
  return { purged: rows.length };
}
