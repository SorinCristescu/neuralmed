import { eq, inArray, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import {
  medSourceSnapshot,
  medStagingRaw,
  medSyncAnomaly,
  medSyncRun,
  medicines,
} from "@/lib/db/tier1/schema";

import { SOURCE_CONFIGS, type MedSource } from "../sources";
import { sha256Hex } from "./fingerprint";
import { parseXlsx } from "./parse";

// The ingestion pipeline (brief §4.1): fetch → hash → fingerprint → stage →
// diff → classify → apply, with the §2 invariants enforced structurally:
//   §2.3 never partially apply — the whole apply is ONE transaction;
//   §2.4 schema drift fails loud — abort + anomaly, never guess;
//   §2.5 idempotent — a known (source, sha256) is a logged no-op.
// Deps are injected so isolation tests drive the full pipeline from fixture
// bytes with zero network and zero object storage.

export type FetchResult =
  | { bytes: Uint8Array; sourceUrl: string }
  | { unavailable: true; sourceUrl: string };

export type SyncDeps = {
  getBytes: () => Promise<FetchResult>;
  /** Store the raw file; returns the storage path. Injectable for tests. */
  uploadRaw?: (path: string, bytes: Uint8Array) => Promise<string | null>;
  /** Fault-injection hook: runs INSIDE the apply transaction (atomicity tests). */
  duringApply?: () => void | Promise<void>;
  /**
   * TEST-ONLY: restrict the diff's view of "current state" to these CIM
   * codes. Production syncs omit it (the file is the whole nomenclator, so
   * absence really means removal); isolation tests set it so a 3-row fixture
   * can't deactivate the rest of the shared dev database.
   */
  scopeCimCodes?: string[];
};

export type SyncOutcome =
  | "unchanged"
  | "applied"
  | "escalated"
  | "failed"
  | "source_unavailable";

export type SyncResult = {
  runId: string;
  outcome: SyncOutcome;
  anomalies: string[]; // kinds written this run
  counts?: { rowsIn: number; added: number; changed: number; removed: number };
};

// Default fetcher: non-2xx is a NORMAL state (source down / correction
// window, §5.4) — outcome 'source_unavailable', no anomaly, no page.
// Network-level errors throw so Inngest retries with backoff.
export async function fetchSource(source: MedSource): Promise<FetchResult> {
  const url = SOURCE_CONFIGS[source].url;
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) return { unavailable: true, sourceUrl: url };
  return { bytes: new Uint8Array(await res.arrayBuffer()), sourceUrl: url };
}

async function defaultUploadRaw(
  path: string,
  bytes: Uint8Array,
): Promise<string | null> {
  const { storageAdmin, MED_SNAPSHOTS_BUCKET } = await import(
    "@/lib/storage/client"
  );
  const { error } = await storageAdmin.storage
    .from(MED_SNAPSHOTS_BUCKET)
    .upload(path, bytes, { contentType: "application/octet-stream" });
  // Raw snapshots are the provenance record (§11) — a storage failure fails
  // the run loudly rather than ingesting without provenance.
  if (error) throw new Error(`Snapshot upload failed: ${error.message}`);
  return `${MED_SNAPSHOTS_BUCKET}/${path}`;
}

// ── Normalised ANMDMR row ──────────────────────────────────────────────────

export type NormMedicine = {
  cimCode: string;
  commercialName: string;
  dci: string | null;
  atcCode: string | null;
  pharmForm: string | null;
  concentration: string | null;
  package: string | null;
  mah: string | null;
  appNumber: string | null;
  appStatus: string | null;
  rcpUrl: string | null;
};

const opt = (v: string | undefined): string | null =>
  v && v.trim() !== "" ? v.trim() : null;

function normalizeMedicineRow(
  raw: Record<string, string>,
): NormMedicine | { invalid: string } {
  const cimCode = (raw.cimCode ?? "").trim();
  const commercialName = (raw.commercialName ?? "").trim();
  if (!cimCode) return { invalid: "cim_code lipsă" };
  if (!commercialName) return { invalid: "denumire comercială lipsă" };
  return {
    cimCode,
    commercialName,
    dci: opt(raw.dci),
    atcCode: opt(raw.atcCode),
    pharmForm: opt(raw.pharmForm),
    concentration: opt(raw.concentration),
    package: opt(raw.package),
    mah: opt(raw.mah),
    appNumber: opt(raw.appNumber),
    appStatus: opt(raw.appStatus),
    rcpUrl: opt(raw.rcpUrl),
  };
}

export type MedicinesDiff = {
  added: NormMedicine[];
  changed: { before: NormMedicine & { active: boolean }; after: NormMedicine }[];
  removed: (NormMedicine & { active: boolean })[]; // active in DB, absent from file
  unchanged: number;
};

const IDENTITY_FIELDS = [
  "commercialName",
  "dci",
  "atcCode",
  "pharmForm",
  "concentration",
  "package",
  "mah",
  "appNumber",
  "appStatus",
  "rcpUrl",
] as const;

export async function diffMedicines(
  incoming: NormMedicine[],
  scopeCimCodes?: string[],
): Promise<MedicinesDiff> {
  const current = await (scopeCimCodes
    ? db1
        .select()
        .from(medicines)
        .where(inArray(medicines.cimCode, scopeCimCodes))
    : db1.select().from(medicines)
  ).then((rows) =>
      new Map(
        rows.map((r) => [
          r.cimCode,
          {
            cimCode: r.cimCode,
            commercialName: r.commercialName,
            dci: r.dci,
            atcCode: r.atcCode,
            pharmForm: r.pharmForm,
            concentration: r.concentration,
            package: r.package,
            mah: r.mah,
            appNumber: r.appNumber,
            appStatus: r.appStatus,
            rcpUrl: r.rcpUrl,
            active: r.active,
          },
        ]),
      ),
    );

  const diff: MedicinesDiff = { added: [], changed: [], removed: [], unchanged: 0 };
  const seen = new Set<string>();
  for (const row of incoming) {
    seen.add(row.cimCode);
    const existing = current.get(row.cimCode);
    if (!existing) {
      diff.added.push(row);
    } else if (
      !existing.active ||
      IDENTITY_FIELDS.some((f) => existing[f] !== row[f])
    ) {
      diff.changed.push({ before: existing, after: row });
    } else {
      diff.unchanged++;
    }
  }
  for (const [cim, existing] of current) {
    if (existing.active && !seen.has(cim)) diff.removed.push(existing);
  }
  return diff;
}

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// ── Run bookkeeping ────────────────────────────────────────────────────────

async function startRun(source: string): Promise<string> {
  const [run] = await db1
    .insert(medSyncRun)
    .values({ source })
    .returning({ id: medSyncRun.id });
  return run.id;
}

async function finishRun(
  runId: string,
  outcome: SyncOutcome,
  extra: Partial<{
    rowsIn: number;
    rowsAdded: number;
    rowsChanged: number;
    rowsRemoved: number;
    error: string;
  }> = {},
): Promise<void> {
  await db1
    .update(medSyncRun)
    .set({ finishedAt: new Date(), outcome, ...extra })
    .where(eq(medSyncRun.id, runId));
}

export async function writeAnomaly(
  runId: string | null,
  kind: string,
  payload: Record<string, unknown>,
): Promise<string> {
  const [row] = await db1
    .insert(medSyncAnomaly)
    .values({ runId, kind, payload })
    .returning({ id: medSyncAnomaly.id });
  return row.id;
}

// ── The pipeline ───────────────────────────────────────────────────────────

export async function runMedicinesSync(
  source: MedSource,
  deps: SyncDeps,
): Promise<SyncResult> {
  const runId = await startRun(source);
  try {
    return await runPipeline(runId, source, deps);
  } catch (err) {
    // Hard failure: recorded so "nothing happened" ≠ "nothing ran" (§5),
    // then rethrown so Inngest retries / Sentry sees it.
    await finishRun(runId, "failed", { error: String(err) }).catch(() => {});
    throw err;
  }
}

async function runPipeline(
  runId: string,
  source: MedSource,
  deps: SyncDeps,
): Promise<SyncResult> {
  const config = SOURCE_CONFIGS[source];

  const fetched = await deps.getBytes();
  if ("unavailable" in fetched) {
    await finishRun(runId, "source_unavailable");
    return { runId, outcome: "source_unavailable", anomalies: [] };
  }
  const { bytes, sourceUrl } = fetched;

  // §5.1 change detection: a content hash we've already processed is a no-op.
  const sha256 = sha256Hex(bytes);
  const existing = await db1
    .select({ id: medSourceSnapshot.id })
    .from(medSourceSnapshot)
    .where(
      sql`${medSourceSnapshot.source} = ${source} AND ${medSourceSnapshot.sha256} = ${sha256}`,
    )
    .limit(1);
  if (existing.length > 0) {
    await finishRun(runId, "unchanged", { rowsIn: 0 });
    return { runId, outcome: "unchanged", anomalies: [] };
  }

  // New content → keep the original file as the provenance record (§11).
  const uploadRaw = deps.uploadRaw ?? defaultUploadRaw;
  const rawPath = await uploadRaw(
    `${source}/${new Date().toISOString()}-${sha256}.xlsx`,
    bytes,
  );

  const [snapshot] = await db1
    .insert(medSourceSnapshot)
    .values({
      source,
      sourceUrl,
      sha256,
      bytes: bytes.byteLength,
      status: "fetched",
      rawPath,
    })
    .returning({ id: medSourceSnapshot.id });

  // §4.2 fingerprint check happens inside parseXlsx, before any mapping.
  const parsed = await parseXlsx(bytes, config);
  if (!parsed.ok) {
    await db1
      .update(medSourceSnapshot)
      .set({ status: "failed", schemaFinger: parsed.fingerprint })
      .where(eq(medSourceSnapshot.id, snapshot.id));
    await writeAnomaly(runId, parsed.kind, {
      source,
      snapshotId: snapshot.id,
      ...parsed.detail,
    });
    await finishRun(runId, "escalated");
    return { runId, outcome: "escalated", anomalies: [parsed.kind] };
  }

  // Stage raw rows exactly as parsed — trace back to source.
  let stagedOffset = 0;
  for (const batch of chunk(parsed.rows, 1000)) {
    await db1.insert(medStagingRaw).values(
      batch.map((raw, i) => ({
        snapshotId: snapshot.id,
        sourceRow: stagedOffset + i + 2, // 1-based + header row
        raw,
      })),
    );
    stagedOffset += batch.length;
  }
  await db1
    .update(medSourceSnapshot)
    .set({ status: "parsed", schemaFinger: parsed.fingerprint })
    .where(eq(medSourceSnapshot.id, snapshot.id));

  const result = await applyForSource(runId, source, snapshot.id, parsed.rows, deps);
  await db1
    .update(medSourceSnapshot)
    .set({ status: result.outcome === "applied" ? "applied" : "failed" })
    .where(eq(medSourceSnapshot.id, snapshot.id));
  return result;
}

async function applyForSource(
  runId: string,
  source: MedSource,
  snapshotId: string,
  rows: Record<string, string>[],
  deps: SyncDeps,
): Promise<SyncResult> {
  if (source === "anmdmr") return applyAnmdmr(runId, rows, deps);
  // canamed / cnas land in Phase B.
  throw new Error(`Apply for source '${source}' not implemented yet`);
}

async function applyAnmdmr(
  runId: string,
  rows: Record<string, string>[],
  deps: SyncDeps,
): Promise<SyncResult> {
  // Normalise + validate. ANY invalid row aborts the run (§4.3 parse_error):
  // a partially-valid nomenclator is exactly the silent corruption we refuse.
  const normalized: NormMedicine[] = [];
  const invalid: { row: number; reason: string }[] = [];
  rows.forEach((raw, i) => {
    const norm = normalizeMedicineRow(raw);
    if ("invalid" in norm) invalid.push({ row: i + 2, reason: norm.invalid });
    else normalized.push(norm);
  });
  if (invalid.length > 0) {
    await writeAnomaly(runId, "parse_error", {
      source: "anmdmr",
      invalidRows: invalid.slice(0, 50),
      invalidCount: invalid.length,
    });
    await finishRun(runId, "escalated", { rowsIn: rows.length });
    return { runId, outcome: "escalated", anomalies: ["parse_error"] };
  }

  const diff = await diffMedicines(normalized, deps.scopeCimCodes);

  // Change classification (§4.3) — completed in Phase C; Phase A treats
  // identity churn as routine.

  const now = new Date();
  await db1.transaction(async (tx) => {
    await deps.duringApply?.(); // fault injection: throwing here must roll back everything
    const upserts = [...diff.added, ...diff.changed.map((c) => c.after)];
    for (const batch of chunk(upserts, 500)) {
      await tx
        .insert(medicines)
        .values(
          batch.map((m) => ({ ...m, firstSeenAt: now, lastSeenAt: now, active: true })),
        )
        .onConflictDoUpdate({
          target: medicines.cimCode,
          set: {
            commercialName: sql`excluded.commercial_name`,
            dci: sql`excluded.dci`,
            atcCode: sql`excluded.atc_code`,
            pharmForm: sql`excluded.pharm_form`,
            concentration: sql`excluded.concentration`,
            package: sql`excluded.package`,
            mah: sql`excluded.mah`,
            appNumber: sql`excluded.app_number`,
            appStatus: sql`excluded.app_status`,
            rcpUrl: sql`excluded.rcp_url`,
            lastSeenAt: now,
            active: true,
          },
        });
    }
    if (diff.removed.length > 0) {
      for (const batch of chunk(diff.removed.map((r) => r.cimCode), 500)) {
        await tx
          .update(medicines)
          .set({ active: false, lastSeenAt: now })
          .where(inArray(medicines.cimCode, batch));
      }
    }
    // Touch last_seen_at on unchanged rows too? No — last_seen_at tracks the
    // last snapshot that CHANGED the row; presence is implied by active=true.
  });

  const counts = {
    rowsIn: rows.length,
    added: diff.added.length,
    changed: diff.changed.length,
    removed: diff.removed.length,
  };
  await finishRun(runId, "applied", {
    rowsIn: counts.rowsIn,
    rowsAdded: counts.added,
    rowsChanged: counts.changed,
    rowsRemoved: counts.removed,
  });
  return { runId, outcome: "applied", anomalies: [], counts };
}
