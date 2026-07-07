// Offline manual-note persistence (TASK-044, FR-015). A manual note filled
// with no connectivity must survive a reload and sync when the network
// returns. We persist the submitted field values to IndexedDB keyed by
// visitId; a pending record is replayed to the server on reconnect / next
// load.
//
// A replay has THREE outcomes, not two:
//   • ok            → the note was written → clear the record;
//   • transient     → offline / network error → KEEP and retry later;
//   • permanent     → the server rejected it on business grounds (the visit
//                     already has a note, validation) → it will NEVER be
//                     accepted, so clear it and surface the error instead of
//                     retrying forever behind a "will sync" banner.
//
// The IndexedDB access sits behind a tiny DraftStore interface so the sync
// orchestration is pure and unit-testable without a browser.

export type PendingManualNote = {
  visitId: string;
  fields: Record<string, unknown>;
  savedAt: number; // epoch ms — when it was queued locally
};

export type SyncResult =
  | { ok: true }
  | { ok: false; permanent: boolean; message: string };

export interface DraftStore {
  put(record: PendingManualNote): Promise<void>;
  get(visitId: string): Promise<PendingManualNote | undefined>;
  delete(visitId: string): Promise<void>;
  all(): Promise<PendingManualNote[]>;
}

const DB_NAME = "neuralmed-offline";
const STORE = "manual-notes";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "visitId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

// Resolves on the TRANSACTION's completion (durable), not merely the request's
// success — so a "saved offline" record is only reported saved once committed.
function tx<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        let result: T;
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => {
          result = req.result;
        };
        req.onerror = () => reject(req.error);
        t.oncomplete = () => {
          db.close();
          resolve(result);
        };
        t.onerror = () => {
          db.close();
          reject(t.error);
        };
        t.onabort = () => {
          db.close();
          reject(t.error);
        };
      }),
  );
}

// The real IndexedDB-backed store. Only usable in the browser.
export const indexedDbDraftStore: DraftStore = {
  put: (record) => tx("readwrite", (s) => s.put(record)).then(() => undefined),
  get: (visitId) => tx("readonly", (s) => s.get(visitId)),
  delete: (visitId) =>
    tx("readwrite", (s) => s.delete(visitId)).then(() => undefined),
  all: () => tx("readonly", (s) => s.getAll()) as Promise<PendingManualNote[]>,
};

type SubmitFn = (fields: Record<string, unknown>) => Promise<SyncResult>;

// Whether a replay outcome means we should stop keeping the record: success,
// or a permanent server rejection (retrying can never help).
function shouldClear(result: SyncResult): boolean {
  return result.ok || result.permanent;
}

// Per-visit single-flight guard, shared across every caller in the tab (the
// per-visit ManualNote AND the global reconnect sweep). Without it the two
// could replay the same record at once, and the loser would see a spurious
// CONFLICT for a note that actually saved.
const inFlight = new Set<string>();

// Runs one replay under the guard. Returns null (skips) if the visit is
// already being replayed elsewhere OR its record vanished (another path just
// synced it) — so a stale snapshot never re-submits an already-saved note.
// The record is re-read HERE so the submitted fields are always current, then
// cleared on success / permanent rejection.
async function guardedReplay(
  visitId: string,
  submit: SubmitFn,
  store: DraftStore,
): Promise<SyncResult | null> {
  if (inFlight.has(visitId)) return null;
  inFlight.add(visitId);
  try {
    const pending = await store.get(visitId);
    if (!pending) return null;
    const result = await submit(pending.fields);
    if (shouldClear(result)) await store.delete(visitId);
    return result;
  } finally {
    inFlight.delete(visitId);
  }
}

// Replay one visit's pending manual note. Clears the record on success OR a
// permanent rejection; keeps it only on a transient failure. Returns null when
// there was nothing pending, or when the visit is already being replayed.
export async function syncPendingManualNote(
  visitId: string,
  submit: SubmitFn,
  store: DraftStore = indexedDbDraftStore,
): Promise<SyncResult | null> {
  return guardedReplay(visitId, submit, store);
}

export type SweepResult = {
  synced: string[];
  rejected: { visitId: string; message: string }[];
};

// Replay every pending manual note (e.g. on an `online` event or app load),
// wherever the physician currently is. Successes and permanent rejections are
// both cleared; transient failures are left to retry.
export async function syncAllPendingManualNotes(
  submit: (visitId: string, fields: Record<string, unknown>) => Promise<SyncResult>,
  store: DraftStore = indexedDbDraftStore,
): Promise<SweepResult> {
  const pending = await store.all();
  const synced: string[] = [];
  const rejected: { visitId: string; message: string }[] = [];
  for (const record of pending) {
    const result = await guardedReplay(
      record.visitId,
      (fields) => submit(record.visitId, fields),
      store,
    );
    if (!result) continue; // nothing queued, gone, or handled elsewhere
    if (result.ok) synced.push(record.visitId);
    else if (result.permanent) {
      rejected.push({ visitId: record.visitId, message: result.message });
    }
  }
  return { synced, rejected };
}
