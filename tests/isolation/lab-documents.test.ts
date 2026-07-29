import { randomUUID } from "node:crypto";

import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import {
  deleteLabDocumentForContext,
  getLabDocumentForContext,
  listLabDocumentsForContext,
  uploadLabDocumentForContext,
  type DocStore,
} from "@/features/lab/server/documents";
import { matchLabTest } from "@/features/lab/server/match";
import type { PracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { runWithPracticeContext } from "@/lib/db/session";

// Lab documents (0056, CI-blocking, live DB): the metadata row is the ONLY
// path to the blob, RLS scopes it to the uploading physician, and magic
// bytes — not the client — decide what gets stored. The blob store is the
// injectable seam, so no Supabase credentials are needed here.

const PDF_BYTES = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // "%PDF-1.4"
const JPG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const JUNK_BYTES = new Uint8Array([0x00, 0x01, 0x02, 0x03, 0x04, 0x05]);

function memoryStore(): DocStore & { paths: string[]; removed: string[] } {
  const blobs = new Map<string, Uint8Array>();
  return {
    paths: [],
    removed: [],
    async upload(path, bytes) {
      this.paths.push(path);
      blobs.set(path, bytes);
    },
    async download(path) {
      const found = blobs.get(path);
      if (!found) throw new Error("blob missing");
      return found;
    },
    async remove(path) {
      this.removed.push(path);
      blobs.delete(path);
    },
  };
}

async function seed() {
  const [practice] = await db1
    .insert(practices)
    .values({
      clerkOrgId: `org_labdoc_${randomUUID().slice(0, 12)}`,
      name: "Cabinet LabDoc",
      specialty: "general",
    })
    .returning({ id: practices.id });
  const docA = randomUUID();
  const docB = randomUUID();
  const patientId = randomUUID();
  const ctx = (memberId: string): PracticeContext => ({
    practiceId: practice.id,
    memberId,
    isAdmin: false,
    clinicalRole: "physician",
  });
  await runWithPracticeContext(ctx(docA), (tx) =>
    tx.execute(sql`
      insert into tier2.patients (id, full_name, created_by_practice_id)
      values (${patientId}, 'Pacient Doc', ${practice.id})
    `),
  );
  return { practiceId: practice.id, docA, docB, patientId, ctx };
}

describe("lab documents (0056)", () => {
  it("uploads, lists and serves back — for the uploading physician only", async () => {
    const s = await seed();
    const store = memoryStore();

    const uploaded = await uploadLabDocumentForContext(
      s.ctx(s.docA),
      { patientId: s.patientId, fileName: "buletin analize.pdf", bytes: PDF_BYTES },
      store,
    );
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;
    expect(uploaded.document.contentType).toBe("application/pdf");
    // Path is {practiceId}/{patientId}/{id}.pdf — the tenancy prefix.
    expect(store.paths[0].startsWith(`${s.practiceId}/${s.patientId}/`)).toBe(true);

    // The uploader lists and reads it back, bytes intact.
    const mine = await listLabDocumentsForContext(s.ctx(s.docA), {
      patientId: s.patientId,
    });
    expect(mine).toHaveLength(1);
    expect(mine[0].fileName).toBe("buletin analize.pdf");

    const served = await getLabDocumentForContext(
      s.ctx(s.docA),
      { documentId: uploaded.document.id },
      store,
    );
    expect(served?.patientId).toBe(s.patientId);
    expect(served?.bytes).toEqual(PDF_BYTES);

    // A same-practice colleague sees NOTHING — list empty, direct id null.
    expect(
      await listLabDocumentsForContext(s.ctx(s.docB), { patientId: s.patientId }),
    ).toHaveLength(0);
    expect(
      await getLabDocumentForContext(
        s.ctx(s.docB),
        { documentId: uploaded.document.id },
        store,
      ),
    ).toBeNull();
  });

  it("accepts an image, rejects junk bytes regardless of filename", async () => {
    const s = await seed();
    const store = memoryStore();

    const photo = await uploadLabDocumentForContext(
      s.ctx(s.docA),
      { patientId: s.patientId, fileName: "poza.jpg", bytes: JPG_BYTES },
      store,
    );
    expect(photo.ok).toBe(true);
    if (photo.ok) expect(photo.document.contentType).toBe("image/jpeg");

    // A .pdf NAME on junk bytes does not get stored — magic bytes decide.
    const junk = await uploadLabDocumentForContext(
      s.ctx(s.docA),
      { patientId: s.patientId, fileName: "analize.pdf", bytes: JUNK_BYTES },
      store,
    );
    expect(junk.ok).toBe(false);
    if (!junk.ok) expect(junk.error.code).toBe("VALIDATION");
    // Nothing junk-shaped reached the store.
    expect(store.paths).toHaveLength(1);
  });

  it("delete: uploader only, removes row + blob, colleague cannot", async () => {
    const s = await seed();
    const store = memoryStore();
    const uploaded = await uploadLabDocumentForContext(
      s.ctx(s.docA),
      { patientId: s.patientId, fileName: "de-sters.pdf", bytes: PDF_BYTES },
      store,
    );
    expect(uploaded.ok).toBe(true);
    if (!uploaded.ok) return;

    // A colleague's delete is a no-op refusal (RLS deletes zero rows).
    expect(
      await deleteLabDocumentForContext(
        s.ctx(s.docB),
        { documentId: uploaded.document.id },
        store,
      ),
    ).toEqual({ ok: false });
    expect(store.removed).toHaveLength(0);

    // The uploader's delete removes the row AND the blob.
    expect(
      await deleteLabDocumentForContext(
        s.ctx(s.docA),
        { documentId: uploaded.document.id },
        store,
      ),
    ).toEqual({ ok: true });
    expect(store.removed).toEqual([store.paths[0]]);
    expect(
      await listLabDocumentsForContext(s.ctx(s.docA), { patientId: s.patientId }),
    ).toHaveLength(0);
  });

  it("refuses an upload against an unknown patient", async () => {
    const s = await seed();
    const store = memoryStore();
    const result = await uploadLabDocumentForContext(
      s.ctx(s.docA),
      { patientId: randomUUID(), fileName: "x.pdf", bytes: PDF_BYTES },
      store,
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("GONE");
  });
});

// The nomenclator matcher's rules, each one pinned to the real-bulletin
// failure that forced it (first live Synevo document, 2026-07-29). Seeds its
// own catalogue rows with a unique marker so the assertions are independent
// of the 1,541 production entries.
describe("matchLabTest (nomenclator linking)", () => {
  const mark = randomUUID().slice(0, 8);
  const seedTest = async (name: string) => {
    await db1.execute(sql`
      insert into tier1.lab_tests (source, name, source_url)
      values ('synevo', ${name}, ${`https://test.local/${mark}/${encodeURIComponent(name)}`})
    `);
  };

  it("links exact names even when a superstring sibling exists", async () => {
    await seedTest(`Colesterol LDL ${mark}`);
    await seedTest(`Colesterol LDL oxidat ${mark}`);
    const match = await matchLabTest(`Colesterol LDL ${mark}`);
    // Without the exact-match fast path, the oxidat sibling's near-identical
    // score would trip the ambiguity margin and refuse the safest link.
    expect(match?.name).toBe(`Colesterol LDL ${mark}`);
  });

  it("does not let a word inside an unrelated name match (the Urea trap)", async () => {
    await seedTest(`Ureaplasma ${mark} cultură și antibiogramă`);
    expect(await matchLabTest(`Urea99${mark}`)).toBeNull();
  });

  it("refuses one-character confusions (HDL vs LDL)", async () => {
    await seedTest(`Zcolesterol HDL ${mark}`);
    expect(await matchLabTest(`Zcolesterol VDL ${mark}x`)).toBeNull();
  });

  it("refuses a short word claiming a much longer name (length guard)", async () => {
    await seedTest(`Lipoproteine cu densitate înaltă foarte lung nume ${mark}`);
    expect(await matchLabTest("densitate")).toBeNull();
  });

  it("refuses when two candidates are near-tied (ambiguity margin)", async () => {
    await seedTest(`Qmagneziu ${mark} seric special`);
    await seedTest(`Qmagneziu ${mark} urinar special`);
    expect(await matchLabTest(`Qmagneziu ${mark} special`)).toBeNull();
  });
});
