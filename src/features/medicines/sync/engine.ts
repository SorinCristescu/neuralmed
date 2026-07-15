import { eq, inArray, sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";
import {
  medSourceSnapshot,
  medStagingRaw,
  medSyncAnomaly,
  medSyncRun,
  medicinePrices,
  medicineReimbursement,
  medicines,
} from "@/lib/db/tier1/schema";

import { SOURCE_CONFIGS, type MedSource } from "../sources";
import { sha256Hex } from "./fingerprint";
import { parseXlsx } from "./parse";
import {
  classifyAnmdmr,
  classifyPrices,
  classifyReimbursement,
  type Anomaly,
} from "./classify";
import { prescribedCimsAmong } from "./prescribed-count";
import {
  diffScd2,
  normalizeDate,
  normalizeNumber,
  Scd2BackdatedError,
  type Scd2Incoming,
  type Scd2Open,
} from "./scd2";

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
  /**
   * CNAS only: validity date of the ordinance being ingested — derived from
   * the LISTING/ordinance, never from the fetch date (§4.5).
   */
  validFrom?: string;
  /**
   * Skip §4.3 classification and apply unconditionally. Set ONLY by the
   * anomaly-resolution path (a human explicitly approved this snapshot).
   */
  force?: boolean;
  /**
   * TEST-ONLY: fixed baseline for row_count_drop instead of the last
   * applied run's rows_in (keeps fixture-sized tests hermetic on a shared
   * DB). `null` disables the check, as on a bootstrap sync.
   */
  previousRowsIn?: number | null;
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
  if (result.outcome !== "escalated") {
    // Escalated snapshots STAY 'parsed' — staged, awaiting a human decision
    // (applyStagedSnapshot). Applied/failed are terminal states.
    await db1
      .update(medSourceSnapshot)
      .set({ status: result.outcome === "applied" ? "applied" : "failed" })
      .where(eq(medSourceSnapshot.id, snapshot.id));
  }
  return result;
}

async function applyForSource(
  runId: string,
  source: MedSource,
  snapshotId: string,
  rows: Record<string, string>[],
  deps: SyncDeps,
): Promise<SyncResult> {
  if (source === "anmdmr") return applyAnmdmr(runId, snapshotId, rows, deps);
  if (source === "canamed") return applyCanamed(runId, snapshotId, rows, deps);
  return applyCnas(runId, snapshotId, rows, deps);
}

// Shared escalation shorthand: anomaly row + escalated run, nothing applied.
async function escalate(
  runId: string,
  kind: string,
  payload: Record<string, unknown>,
  rowsIn?: number,
): Promise<SyncResult> {
  await writeAnomaly(runId, kind, payload);
  await finishRun(runId, "escalated", rowsIn === undefined ? {} : { rowsIn });
  return { runId, outcome: "escalated", anomalies: [kind] };
}

// §4.3: ANY anomaly → stage + escalate, DO NOT apply. The snapshot stays
// 'parsed' (staged); a human resolution re-applies it via applyStagedSnapshot.
async function escalateMany(
  runId: string,
  snapshotId: string,
  anomalies: Anomaly[],
  rowsIn: number,
  extra: Record<string, unknown> = {},
): Promise<SyncResult> {
  for (const a of anomalies) {
    await writeAnomaly(runId, a.kind, { ...a.payload, ...extra, snapshotId });
  }
  await finishRun(runId, "escalated", { rowsIn });
  return { runId, outcome: "escalated", anomalies: anomalies.map((a) => a.kind) };
}

async function previousAppliedRowsIn(source: MedSource): Promise<number | null> {
  const rows = await db1
    .select({ rowsIn: medSyncRun.rowsIn })
    .from(medSyncRun)
    .where(sql`${medSyncRun.source} = ${source} AND ${medSyncRun.outcome} = 'applied'`)
    .orderBy(sql`${medSyncRun.startedAt} DESC`)
    .limit(1);
  return rows[0]?.rowsIn ?? null;
}

// Human-approved re-apply for an escalated snapshot (anomaly resolution
// 'apply'): reload the STAGED rows — exactly what was fetched and parsed —
// and run the same apply path with classification skipped.
export async function applyStagedSnapshot(
  source: MedSource,
  snapshotId: string,
  opts: { validFrom?: string } = {},
): Promise<SyncResult> {
  const staged = await db1
    .select({ raw: medStagingRaw.raw, sourceRow: medStagingRaw.sourceRow })
    .from(medStagingRaw)
    .where(eq(medStagingRaw.snapshotId, snapshotId))
    .orderBy(medStagingRaw.sourceRow);
  if (staged.length === 0) {
    throw new Error(`No staged rows for snapshot ${snapshotId}`);
  }
  const rows = staged.map((s) => s.raw as Record<string, string>);
  const runId = await startRun(source);
  try {
    const result = await applyForSource(runId, source, snapshotId, rows, {
      getBytes: () => {
        throw new Error("unreachable: staged apply");
      },
      force: true,
      validFrom: opts.validFrom,
    });
    if (result.outcome === "applied") {
      await db1
        .update(medSourceSnapshot)
        .set({ status: "applied" })
        .where(eq(medSourceSnapshot.id, snapshotId));
    }
    return result;
  } catch (err) {
    await finishRun(runId, "failed", { error: String(err) }).catch(() => {});
    throw err;
  }
}

// Join-key integrity (§1): the CIM code is canonical. A price/reimbursement
// row for a CIM the nomenclator doesn't know is escalated, never dropped.
async function findUnknownCims(cims: string[]): Promise<string[]> {
  const unique = [...new Set(cims)];
  const known = new Set<string>();
  for (const batch of chunk(unique, 1000)) {
    const rows = await db1
      .select({ cimCode: medicines.cimCode })
      .from(medicines)
      .where(inArray(medicines.cimCode, batch));
    for (const r of rows) known.add(r.cimCode);
  }
  return unique.filter((c) => !known.has(c));
}

async function applyAnmdmr(
  runId: string,
  snapshotId: string,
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

  // §4.3 classification: any anomaly stages + escalates, nothing applies.
  if (!deps.force) {
    const anomalies = classifyAnmdmr({
      added: diff.added.length,
      changed: diff.changed.map((c) => ({
        cimCode: c.after.cimCode,
        beforeStatus: c.before.appStatus,
        afterStatus: c.after.appStatus,
      })),
      removedCims: diff.removed.map((r) => r.cimCode),
      prescribedRemovedCims: await prescribedCimsAmong(
        diff.removed.map((r) => r.cimCode),
      ),
      rowsIn: rows.length,
      previousRowsIn:
        deps.previousRowsIn !== undefined
          ? deps.previousRowsIn
          : await previousAppliedRowsIn("anmdmr"),
      hadPriorState:
        diff.unchanged + diff.changed.length + diff.removed.length > 0,
      tolerances: SOURCE_CONFIGS.anmdmr.tolerances,
    });
    if (anomalies.length > 0) {
      return escalateMany(runId, snapshotId, anomalies, rows.length);
    }
  }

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

// ── CANAMED: SCD2 price versions ───────────────────────────────────────────

type PriceValues = {
  priceProducer: number | null;
  priceWholesale: number | null;
  priceRetail: number | null;
};

const asNum = (v: string | null): number | null => (v === null ? null : Number(v));

async function applyCanamed(
  runId: string,
  snapshotId: string,
  rows: Record<string, string>[],
  deps: SyncDeps,
): Promise<SyncResult> {
  const incoming: Scd2Incoming<PriceValues>[] = [];
  const invalid: { row: number; reason: string }[] = [];
  rows.forEach((raw, i) => {
    const cim = (raw.cimCode ?? "").trim();
    const validFrom = normalizeDate(raw.validFrom ?? "");
    const producer = normalizeNumber(raw.priceProducer ?? "");
    const wholesale = normalizeNumber(raw.priceWholesale ?? "");
    const retail = normalizeNumber(raw.priceRetail ?? "");
    if (!cim) invalid.push({ row: i + 2, reason: "cim_code lipsă" });
    else if (!validFrom) invalid.push({ row: i + 2, reason: "dată valabilitate invalidă" });
    else if (producer === undefined || wholesale === undefined || retail === undefined)
      invalid.push({ row: i + 2, reason: "preț nenumeric" });
    else
      incoming.push({
        key: cim,
        validFrom,
        values: {
          priceProducer: asNum(producer),
          priceWholesale: asNum(wholesale),
          priceRetail: asNum(retail),
        },
      });
  });
  if (invalid.length > 0) {
    return escalate(
      runId,
      "parse_error",
      { source: "canamed", invalidRows: invalid.slice(0, 50), invalidCount: invalid.length },
      rows.length,
    );
  }

  const unknown = await findUnknownCims(incoming.map((r) => r.key));
  if (unknown.length > 0) {
    return escalate(
      runId,
      "parse_error",
      { source: "canamed", reason: "cim necunoscut în nomenclator", unknownCims: unknown.slice(0, 50), unknownCount: unknown.length },
      rows.length,
    );
  }

  const openRows: Scd2Open<PriceValues>[] = [];
  for (const batch of chunk([...new Set(incoming.map((r) => r.key))], 1000)) {
    const found = await db1
      .select()
      .from(medicinePrices)
      .where(
        sql`${inArray(medicinePrices.cimCode, batch)} AND ${medicinePrices.validTo} IS NULL`,
      );
    for (const r of found) {
      openRows.push({
        id: r.id,
        key: r.cimCode,
        validFrom: r.validFrom,
        values: {
          priceProducer: asNum(r.priceProducer),
          priceWholesale: asNum(r.priceWholesale),
          priceRetail: asNum(r.priceRetail),
        },
      });
    }
  }

  let plan;
  try {
    plan = diffScd2(incoming, openRows);
  } catch (err) {
    if (err instanceof Scd2BackdatedError) {
      return escalate(
        runId,
        "parse_error",
        { source: "canamed", reason: "versiune retrodatată", key: err.key, incomingFrom: err.incomingFrom, openFrom: err.openFrom },
        rows.length,
      );
    }
    throw err;
  }

  // §4.3 classification: price jumps beyond tolerance, mass change, row drop.
  if (!deps.force) {
    const openByKey = new Map(openRows.map((o) => [o.key, o]));
    const jumps: { cimCode: string; field: string; from: number; to: number }[] = [];
    for (const r of incoming) {
      const open = openByKey.get(r.key);
      if (!open) continue;
      for (const field of ["priceProducer", "priceWholesale", "priceRetail"] as const) {
        const from = open.values[field];
        const to = r.values[field];
        if (from !== null && to !== null && from !== to) {
          jumps.push({ cimCode: r.key, field, from, to });
        }
      }
    }
    const anomalies = classifyPrices({
      jumps,
      changedTotal:
        plan.opens.length + plan.closes.length + plan.corrections.length,
      rowsIn: rows.length,
      previousRowsIn:
        deps.previousRowsIn !== undefined
          ? deps.previousRowsIn
          : await previousAppliedRowsIn("canamed"),
      hadPriorState: openRows.length > 0,
      tolerances: SOURCE_CONFIGS.canamed.tolerances,
    });
    if (anomalies.length > 0) {
      return escalateMany(runId, snapshotId, anomalies, rows.length);
    }
  }

  const toRow = (r: Scd2Incoming<PriceValues>) => ({
    cimCode: r.key,
    priceProducer: r.values.priceProducer?.toString() ?? null,
    priceWholesale: r.values.priceWholesale?.toString() ?? null,
    priceRetail: r.values.priceRetail?.toString() ?? null,
    validFrom: r.validFrom,
    snapshotId,
  });
  await db1.transaction(async (tx) => {
    await deps.duringApply?.();
    for (const c of plan.closes) {
      await tx
        .update(medicinePrices)
        .set({ validTo: c.validTo })
        .where(eq(medicinePrices.id, c.id));
    }
    for (const c of plan.corrections) {
      await tx
        .update(medicinePrices)
        .set({
          priceProducer: c.values.priceProducer?.toString() ?? null,
          priceWholesale: c.values.priceWholesale?.toString() ?? null,
          priceRetail: c.values.priceRetail?.toString() ?? null,
          snapshotId,
        })
        .where(eq(medicinePrices.id, c.id));
    }
    for (const batch of chunk(plan.opens, 500)) {
      await tx.insert(medicinePrices).values(batch.map(toRow));
    }
  });

  const counts = {
    rowsIn: rows.length,
    added: plan.opens.length,
    changed: plan.closes.length + plan.corrections.length,
    removed: 0,
  };
  await finishRun(runId, "applied", {
    rowsIn: counts.rowsIn,
    rowsAdded: counts.added,
    rowsChanged: counts.changed,
    rowsRemoved: 0,
  });
  return { runId, outcome: "applied", anomalies: [], counts };
}

// ── CNAS: SCD2 reimbursement versions (valid_from = ordinance date, §4.5) ──

const SUBLISTS = new Set(["A", "B", "C1", "C2", "C3", "D", "E1", "E2"]);

type ReimbValues = {
  referencePrice: number | null;
  copayPercent: number | null;
};

async function applyCnas(
  runId: string,
  snapshotId: string,
  rows: Record<string, string>[],
  deps: SyncDeps,
): Promise<SyncResult> {
  const validFrom = deps.validFrom && normalizeDate(deps.validFrom);
  if (!validFrom) {
    return escalate(
      runId,
      "parse_error",
      { source: "cnas", reason: "dată de valabilitate a ordinului lipsă/invalidă (§4.5)" },
      rows.length,
    );
  }

  const incoming: Scd2Incoming<ReimbValues>[] = [];
  const invalid: { row: number; reason: string }[] = [];
  rows.forEach((raw, i) => {
    const cim = (raw.cimCode ?? "").trim();
    const sublist = (raw.sublist ?? "").trim().toUpperCase();
    const referencePrice = normalizeNumber(raw.referencePrice ?? "");
    const copayPercent = normalizeNumber(raw.copayPercent ?? "");
    if (!cim) invalid.push({ row: i + 2, reason: "cim_code lipsă" });
    else if (!SUBLISTS.has(sublist)) invalid.push({ row: i + 2, reason: `sublistă necunoscută: ${sublist}` });
    else if (referencePrice === undefined || copayPercent === undefined)
      invalid.push({ row: i + 2, reason: "valoare nenumerică" });
    else
      incoming.push({
        key: `${cim}|${sublist}`,
        validFrom,
        values: {
          referencePrice: asNum(referencePrice),
          copayPercent: asNum(copayPercent),
        },
      });
  });
  if (invalid.length > 0) {
    return escalate(
      runId,
      "parse_error",
      { source: "cnas", invalidRows: invalid.slice(0, 50), invalidCount: invalid.length },
      rows.length,
    );
  }

  const cims = incoming.map((r) => r.key.split("|")[0]);
  const unknown = await findUnknownCims(cims);
  if (unknown.length > 0) {
    return escalate(
      runId,
      "parse_error",
      { source: "cnas", reason: "cim necunoscut în nomenclator", unknownCims: unknown.slice(0, 50), unknownCount: unknown.length },
      rows.length,
    );
  }

  const openRows: Scd2Open<ReimbValues>[] = [];
  for (const batch of chunk([...new Set(cims)], 1000)) {
    const found = await db1
      .select()
      .from(medicineReimbursement)
      .where(
        sql`${inArray(medicineReimbursement.cimCode, batch)} AND ${medicineReimbursement.validTo} IS NULL`,
      );
    for (const r of found) {
      openRows.push({
        id: r.id,
        key: `${r.cimCode}|${r.sublist}`,
        validFrom: r.validFrom,
        values: {
          referencePrice: asNum(r.referencePrice),
          copayPercent: asNum(r.copayPercent),
        },
      });
    }
  }

  let plan;
  try {
    plan = diffScd2(incoming, openRows);
  } catch (err) {
    if (err instanceof Scd2BackdatedError) {
      return escalate(
        runId,
        "parse_error",
        { source: "cnas", reason: "versiune retrodatată", key: err.key, incomingFrom: err.incomingFrom, openFrom: err.openFrom },
        rows.length,
      );
    }
    throw err;
  }

  // §4.3: reimbursement updates are routine; volume guards still apply.
  if (!deps.force) {
    const anomalies = classifyReimbursement({
      changedTotal:
        plan.opens.length + plan.closes.length + plan.corrections.length,
      rowsIn: rows.length,
      previousRowsIn:
        deps.previousRowsIn !== undefined
          ? deps.previousRowsIn
          : await previousAppliedRowsIn("cnas"),
      hadPriorState: openRows.length > 0,
      tolerances: SOURCE_CONFIGS.cnas.tolerances,
    });
    if (anomalies.length > 0) {
      // validFrom rides along so a human 'apply' can replay the ordinance.
      return escalateMany(runId, snapshotId, anomalies, rows.length, { validFrom });
    }
  }

  const toRow = (r: Scd2Incoming<ReimbValues>) => {
    const [cimCode, sublist] = r.key.split("|");
    return {
      cimCode,
      sublist,
      referencePrice: r.values.referencePrice?.toString() ?? null,
      copayPercent: r.values.copayPercent?.toString() ?? null,
      validFrom: r.validFrom,
      snapshotId,
    };
  };
  await db1.transaction(async (tx) => {
    await deps.duringApply?.();
    for (const c of plan.closes) {
      await tx
        .update(medicineReimbursement)
        .set({ validTo: c.validTo })
        .where(eq(medicineReimbursement.id, c.id));
    }
    for (const c of plan.corrections) {
      await tx
        .update(medicineReimbursement)
        .set({
          referencePrice: c.values.referencePrice?.toString() ?? null,
          copayPercent: c.values.copayPercent?.toString() ?? null,
          snapshotId,
        })
        .where(eq(medicineReimbursement.id, c.id));
    }
    for (const batch of chunk(plan.opens, 500)) {
      await tx.insert(medicineReimbursement).values(batch.map(toRow));
    }
  });

  const counts = {
    rowsIn: rows.length,
    added: plan.opens.length,
    changed: plan.closes.length + plan.corrections.length,
    removed: 0,
  };
  await finishRun(runId, "applied", {
    rowsIn: counts.rowsIn,
    rowsAdded: counts.added,
    rowsChanged: counts.changed,
    rowsRemoved: 0,
  });
  return { runId, outcome: "applied", anomalies: [], counts };
}
