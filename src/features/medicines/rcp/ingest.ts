import { and, eq, isNull, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import { medicineRcp, medicines } from "@/lib/db/tier1/schema";

import { sha256Hex } from "../sync/fingerprint";
import { sliceSection45 } from "./slice";

// RCP ingestion core (brief §9.2). Links are DISCOVERED from the nomenclator
// (medicines.rcp_url), never constructed from the CIM (§9.2). Deterministic
// text extraction + §4.5 slice, versioned by superseded_at. NO LLM anywhere
// in this path (§9.3) — the extractor is unpdf (mechanical) and the slicer is
// pure string ops. Injectable deps keep tests hermetic.

export type RcpDeps = {
  fetchPdf: (url: string) => Promise<Uint8Array | null>;
  extractText: (bytes: Uint8Array) => Promise<string>;
  uploadRaw?: (path: string, bytes: Uint8Array) => Promise<string | null>;
};

export type RcpIngestResult =
  | { cimCode: string; outcome: "unchanged" | "ingested"; sliceOk?: boolean }
  | { cimCode: string; outcome: "unavailable" };

// Real extractor: unpdf, dynamically imported (already a dependency). This is
// the ONLY text path — no model call, asserted by test.
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(bytes);
  const result = await extractText(pdf, { mergePages: true });
  return Array.isArray(result.text) ? result.text.join("\n") : result.text;
}

async function defaultUploadRaw(path: string, bytes: Uint8Array): Promise<string | null> {
  const { storageAdmin, MED_SNAPSHOTS_BUCKET } = await import("@/lib/storage/client");
  const { error } = await storageAdmin.storage
    .from(MED_SNAPSHOTS_BUCKET)
    .upload(path, bytes, { contentType: "application/pdf" });
  if (error) throw new Error(`RCP upload failed: ${error.message}`);
  return `${MED_SNAPSHOTS_BUCKET}/${path}`;
}

function versionFromUrl(url: string): string {
  // ANMDMR pattern anm.ro/_/_RCP/RCP_{cim}_{date}.pdf — pull the date suffix,
  // anchored to `.pdf` so the digits of a CIM code (W + 8 digits) never read
  // as a date.
  const m = url.match(/_(?:(\d{4}-\d{2}-\d{2})|(\d{8}))\.pdf/i);
  if (m?.[1]) return m[1];
  if (m?.[2]) return `${m[2].slice(0, 4)}-${m[2].slice(4, 6)}-${m[2].slice(6, 8)}`;
  return "1970-01-01"; // unknown; the row still supersedes by fetched_at order
}

// Ingest the RCP for one medicine. Idempotent by (cim, sha256): an unchanged
// PDF is skipped; a new one is stored, sliced, inserted, and supersedes the
// prior current version.
export async function ingestRcpForMedicine(
  cimCode: string,
  rcpUrl: string,
  deps: RcpDeps,
): Promise<RcpIngestResult> {
  const bytes = await deps.fetchPdf(rcpUrl);
  if (!bytes) return { cimCode, outcome: "unavailable" };

  const sha256 = sha256Hex(bytes);
  const existing = await db1
    .select({ id: medicineRcp.id })
    .from(medicineRcp)
    .where(and(eq(medicineRcp.cimCode, cimCode), eq(medicineRcp.sha256, sha256)))
    .limit(1);
  if (existing.length > 0) return { cimCode, outcome: "unchanged" };

  const fullText = await deps.extractText(bytes);
  const slice = sliceSection45(fullText);
  const uploadRaw = deps.uploadRaw ?? defaultUploadRaw;
  const rawPath = await uploadRaw(`rcp/${cimCode}/${sha256}.pdf`, bytes);

  await db1.transaction(async (tx) => {
    // Supersede any current version before inserting the new one.
    await tx
      .update(medicineRcp)
      .set({ supersededAt: new Date() })
      .where(and(eq(medicineRcp.cimCode, cimCode), isNull(medicineRcp.supersededAt)));
    await tx.insert(medicineRcp).values({
      cimCode,
      rcpUrl,
      rcpVersion: versionFromUrl(rcpUrl),
      sha256,
      rawPath: rawPath ?? "",
      fullText,
      section45: slice.sliceOk ? slice.section : null,
      sliceOk: slice.sliceOk,
    });
  });

  return { cimCode, outcome: "ingested", sliceOk: slice.sliceOk };
}

// Medicines whose RCP link is new or changed since the last stored version.
export async function medicinesNeedingRcp(
  limit: number,
): Promise<{ cimCode: string; rcpUrl: string }[]> {
  const rows = await db1.execute(sql`
    SELECT m.cim_code, m.rcp_url
    FROM tier1.medicines m
    LEFT JOIN tier1.medicine_rcp r
      ON r.cim_code = m.cim_code AND r.superseded_at IS NULL
    WHERE m.active = true
      AND m.rcp_url IS NOT NULL
      AND (r.id IS NULL OR r.rcp_url <> m.rcp_url)
    ORDER BY m.cim_code
    LIMIT ${limit}
  `);
  return (rows as unknown as { cim_code: string; rcp_url: string }[]).map((r) => ({
    cimCode: r.cim_code,
    rcpUrl: r.rcp_url,
  }));
}
