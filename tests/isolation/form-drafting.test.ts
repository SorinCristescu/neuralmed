import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

// Live pipeline test for TASK-023 (FR-002): real Storage download, real
// unpdf parse, real Sonnet tool-use draft, real Zod gate — everything the
// Inngest function does except the event transport. Skipped when the
// external credentials aren't present (e.g. the CI postgres-only job).

const hasCreds = Boolean(
  process.env.ANTHROPIC_API_KEY &&
    process.env.SUPABASE_SECRET_KEY &&
    process.env.NEXT_PUBLIC_SUPABASE_URL,
);

// A minimal one-page PDF with the text of a cardiology consultation form.
// pdf.js reconstructs the xref if offsets drift, so approximate offsets are
// fine — what matters is the content stream text.
function cardiologyPdf(): Uint8Array {
  const lines = [
    "FISA DE CONSULTATIE CARDIOLOGIE",
    "Motivul prezentarii:",
    "Istoric cardiovascular:",
    "Tensiune arteriala sistolica (mmHg):",
    "Frecventa cardiaca (bpm):",
    "Ritm: sinusal / fibrilatie atriala / flutter",
    "Semne de alarma prezente: DA / NU",
    "Diagnostic (cod ICD-10):",
    "Tratament recomandat (medicatie, doze):",
    "Data urmatorului control:",
  ];
  const content = lines
    .map((l, i) => `BT /F1 12 Tf 50 ${760 - i * 24} Td (${l}) Tj ET`)
    .join("\n");
  const pdf = `%PDF-1.4
1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj
2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj
3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj
4 0 obj << /Length ${content.length} >> stream
${content}
endstream endobj
5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj
trailer << /Root 1 0 R /Size 6 >>
%%EOF`;
  return new TextEncoder().encode(pdf);
}

describe.skipIf(!hasCreds)("draft-form-from-upload pipeline (live)", () => {
  let uploadId: string;
  let practiceId: string;

  beforeAll(async () => {
    const { storageAdmin, FORM_UPLOADS_BUCKET } = await import(
      "@/lib/storage/client"
    );
    const { db1 } = await import("@/lib/db/tier1/client");
    const { practices } = await import("@/lib/db/tier1/schema");

    const [practice] = await db1
      .insert(practices)
      .values({
        clerkOrgId: `org_test_drafting_${Date.now()}`,
        name: "Cabinet test drafting",
        specialty: "cardiology",
      })
      .returning({ id: practices.id });
    practiceId = practice.id;

    uploadId = `${practiceId}/${crypto.randomUUID()}.pdf`;
    const { error } = await storageAdmin.storage
      .from(FORM_UPLOADS_BUCKET)
      .upload(uploadId, cardiologyPdf(), { contentType: "application/pdf" });
    if (error) throw new Error(`seed upload failed: ${error.message}`);
  });

  afterAll(async () => {
    const { storageAdmin, FORM_UPLOADS_BUCKET } = await import(
      "@/lib/storage/client"
    );
    const { db1 } = await import("@/lib/db/tier1/client");
    const { practices } = await import("@/lib/db/tier1/schema");
    await storageAdmin.storage.from(FORM_UPLOADS_BUCKET).remove([uploadId]);
    await db1.delete(practices).where(eq(practices.id, practiceId));
  });

  it(
    "extracts the PDF text and drafts a plausible, contract-valid schema",
    { timeout: 180_000 },
    async () => {
      const { extractDocumentText, draftSchema } = await import(
        "@/inngest/draft-form-from-upload"
      );

      const extracted = await extractDocumentText(uploadId);
      expect(extracted.ok, "PDF text extraction").toBe(true);
      if (!extracted.ok) return;
      expect(extracted.value.kind).toBe("text");
      if (extracted.value.kind !== "text") return;
      expect(extracted.value.text).toContain("CARDIOLOGIE");
      expect(extracted.value.text).toContain("Tensiune");

      const drafted = await draftSchema(practiceId, extracted.value, uploadId);
      expect(drafted.ok, "AI draft passes the Zod contract").toBe(true);
      if (!drafted.ok) return;

      const schema = drafted.value;
      expect(schema.locale).toBe("ro");
      expect(schema.fields.length).toBeGreaterThanOrEqual(5);

      // Plausibility: blood pressure became a number field; the diagnosis
      // field carries the icd10 safety type; medication is safety-typed.
      const joined = JSON.stringify(schema.fields).toLowerCase();
      expect(joined).toContain("tensiune");
      expect(schema.fields.some((f) => f.type === "number")).toBe(true);
      expect(schema.fields.some((f) => f.safetyType === "icd10")).toBe(true);
      expect(schema.fields.some((f) => f.safetyType === "medication")).toBe(true);

      // Usage accounting landed for this practice.
      const { db1 } = await import("@/lib/db/tier1/client");
      const { aiUsage } = await import("@/lib/db/tier1/schema");
      const rows = await db1
        .select()
        .from(aiUsage)
        .where(eq(aiUsage.practiceId, practiceId));
      expect(rows.length).toBeGreaterThanOrEqual(1);
      expect(rows[0].task).toBe("form_draft");
    },
  );

  // 7.9: a scan is no longer a failure — it is read by the model as a PDF.
  it("hands an image-only (textless) PDF on as a scan, with its page count", async () => {
    const { storageAdmin, FORM_UPLOADS_BUCKET } = await import(
      "@/lib/storage/client"
    );
    const { extractDocumentText } = await import(
      "@/inngest/draft-form-from-upload"
    );
    const emptyPdfPath = `${practiceId}/${crypto.randomUUID()}.pdf`;
    const emptyPdf = new TextEncoder().encode(
      "%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >> endobj\ntrailer << /Root 1 0 R /Size 4 >>\n%%EOF",
    );
    await storageAdmin.storage
      .from(FORM_UPLOADS_BUCKET)
      .upload(emptyPdfPath, emptyPdf, { contentType: "application/pdf" });
    try {
      const outcome = await extractDocumentText(emptyPdfPath);
      expect(outcome).toEqual({ ok: true, value: { kind: "scanned", pages: 1 } });
    } finally {
      await storageAdmin.storage
        .from(FORM_UPLOADS_BUCKET)
        .remove([emptyPdfPath]);
    }
  });
});
