import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/storage/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/storage/client")>();
  if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) return actual;
  const { memoryStorage } = await import("../helpers/memory-storage");
  return { ...actual, storageAdmin: memoryStorage() };
});

import {
  SUPPORT_BUCKET,
  attachVerifiedUploads,
  prepareUploads,
  purgeClosedAttachments,
  signedAttachmentUrls,
  verifyPendingUploads,
} from "@/features/support/server/attachments";
import { createTicket, getThreadFor, type SupportSender } from "@/features/support/server/tickets";
import { db1 } from "@/lib/db/tier1/client";
import { members, practices, supportAttachments, supportTickets } from "@/lib/db/tier1/schema";
import { storageAdmin } from "@/lib/storage/client";

// Suport screenshots (#226): uploaded straight to storage under the sender's
// pending folder, checked by their bytes, then moved to the sesizare.

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 1, 2, 3]);

async function cabinet(): Promise<SupportSender & { source: "cabinet" }> {
  const suffix = randomUUID().slice(0, 12);
  const [practice] = await db1.insert(practices).values({ clerkOrgId: `org_att_${suffix}`, name: "Cabinet Capturi", specialty: "cardiologie" }).returning({ id: practices.id });
  const clerkUserId = `user_${suffix}`;
  const [m] = await db1.insert(members).values({ practiceId: practice.id, clerkUserId, role: "none", isAdmin: true, displayName: "Ana" }).returning({ id: members.id });
  return { source: "cabinet", practiceId: practice.id, memberId: m.id, clerkUserId, name: "Ana", email: null };
}

async function upload(path: string, bytes: Uint8Array, mime = "image/png") {
  const { error } = await storageAdmin.storage.from(SUPPORT_BUCKET).upload(path, new Blob([bytes as BlobPart], { type: mime }));
  if (error) throw new Error(error.message);
}

describe("support attachments (#226)", () => {
  it("prepares signed uploads only under the sender's pending folder, within the limits", async () => {
    const r = await prepareUploads("user_x", [{ mime: "image/png", size: 100 }]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.uploads[0].path).toMatch(/^pending\/user_x\/[0-9a-f-]{36}$/);
    expect(await prepareUploads("user_x", [{ mime: "application/pdf", size: 100 }])).toMatchObject({ ok: false });
  });

  it("attaches a real PNG to the sesizare's first message, readable through a signed URL", async () => {
    const sender = await cabinet();
    const prepared = await prepareUploads(sender.clerkUserId, [{ mime: "image/png", size: PNG.length }]);
    if (!prepared.ok) throw new Error("not prepared");
    const path = prepared.uploads[0].path;
    await upload(path, PNG);

    const verified = await verifyPendingUploads(sender.clerkUserId, [path]);
    expect(verified.ok).toBe(true);
    if (!verified.ok) return;
    const created = await createTicket(sender, { category: "bug", subject: "Cu captură", body: "Vezi imaginea.", pagePath: null }, { userAgent: null, appVersion: null });
    if (!created.ok) throw new Error("not created");
    await attachVerifiedUploads(created.id, created.messageId, verified.files);

    const rows = await db1.select().from(supportAttachments).where(eq(supportAttachments.ticketId, created.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ mime: "image/png", sizeBytes: PNG.length, messageId: created.messageId });
    expect(rows[0].storagePath.startsWith(`${created.id}/`)).toBe(true);

    const thread = await getThreadFor(sender, created.id);
    const atts = thread?.messages[0].attachments ?? [];
    expect(atts).toHaveLength(1);
    const urls = await signedAttachmentUrls(atts);
    expect(urls[atts[0].id]).toBeTruthy();
  });

  it("refuses another sender's path, a file that is not an image, and a missing upload", async () => {
    const pdfPath = `pending/user_a/${randomUUID()}`;
    await upload(pdfPath, PDF, "image/png");
    expect(await verifyPendingUploads("user_b", [pdfPath])).toMatchObject({ ok: false });
    expect(await verifyPendingUploads("user_a", [pdfPath])).toMatchObject({ ok: false });
    expect(await verifyPendingUploads("user_a", [`pending/user_a/${randomUUID()}`])).toMatchObject({ ok: false });
    expect(await verifyPendingUploads("user_a", ["../x", "pending/user_a/../../etc"])).toMatchObject({ ok: false });
  });

  it("deletes the screenshots of sesizări closed more than 90 days ago, and only those (#229)", async () => {
    const sender = await cabinet();
    const withImage = async () => {
      const prepared = await prepareUploads(sender.clerkUserId, [{ mime: "image/png", size: PNG.length }]);
      if (!prepared.ok) throw new Error("not prepared");
      await upload(prepared.uploads[0].path, PNG);
      const verified = await verifyPendingUploads(sender.clerkUserId, [prepared.uploads[0].path]);
      if (!verified.ok) throw new Error("not verified");
      const created = await createTicket(sender, { category: "bug", subject: "x", body: "y", pagePath: null }, { userAgent: null, appVersion: null });
      if (!created.ok) throw new Error("not created");
      await attachVerifiedUploads(created.id, created.messageId, verified.files);
      return created.id;
    };
    const now = new Date();
    const old = await withImage();
    const recent = await withImage();
    const open = await withImage();
    await db1.update(supportTickets).set({ status: "closed", closedAt: new Date(now.getTime() - 91 * 86_400_000) }).where(eq(supportTickets.id, old));
    await db1.update(supportTickets).set({ status: "closed", closedAt: new Date(now.getTime() - 10 * 86_400_000) }).where(eq(supportTickets.id, recent));

    await purgeClosedAttachments(now);

    const [gone] = await db1.select().from(supportAttachments).where(eq(supportAttachments.ticketId, old));
    expect(gone.purgedAt).not.toBeNull();
    expect((await storageAdmin.storage.from(SUPPORT_BUCKET).download(gone.storagePath)).error).toBeTruthy();
    expect((await getThreadFor(sender, old))?.messages[0].attachments[0].path).toBeNull();
    for (const kept of [recent, open]) {
      const [row] = await db1.select().from(supportAttachments).where(eq(supportAttachments.ticketId, kept));
      expect(row.purgedAt, kept).toBeNull();
    }
  });
});
