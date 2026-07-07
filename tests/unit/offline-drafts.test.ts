import { describe, expect, it } from "vitest";

import {
  syncAllPendingManualNotes,
  syncPendingManualNote,
  type DraftStore,
  type PendingManualNote,
} from "@/lib/capture/offlineDrafts";

// TASK-044: the offline sync orchestration — pure over an injectable store, so
// the "survives reload + syncs on reconnect, retries transient but NOT
// permanent failures" contract is testable without a browser IndexedDB.

function fakeStore(seed: PendingManualNote[] = []): DraftStore & {
  map: Map<string, PendingManualNote>;
} {
  const map = new Map(seed.map((r) => [r.visitId, r]));
  return {
    map,
    put: async (r) => void map.set(r.visitId, r),
    get: async (id) => map.get(id),
    delete: async (id) => void map.delete(id),
    all: async () => [...map.values()],
  };
}

const rec = (visitId: string): PendingManualNote => ({
  visitId,
  fields: { motiv: "durere" },
  savedAt: 1,
});

const transient = { ok: false as const, permanent: false, message: "offline" };
const permanent = { ok: false as const, permanent: true, message: "deja o notă" };

describe("syncPendingManualNote", () => {
  it("returns null when nothing is queued", async () => {
    const store = fakeStore();
    expect(await syncPendingManualNote("v1", async () => ({ ok: true }), store)).toBeNull();
  });

  it("clears the record on a successful sync", async () => {
    const store = fakeStore([rec("v1")]);
    const result = await syncPendingManualNote("v1", async () => ({ ok: true }), store);
    expect(result).toEqual({ ok: true });
    expect(store.map.has("v1")).toBe(false);
  });

  it("KEEPS the record on a transient failure (retry later)", async () => {
    const store = fakeStore([rec("v1")]);
    const result = await syncPendingManualNote("v1", async () => transient, store);
    expect(result).toEqual(transient);
    expect(store.map.has("v1")).toBe(true);
  });

  it("CLEARS the record on a permanent rejection (never accepted)", async () => {
    const store = fakeStore([rec("v1")]);
    const result = await syncPendingManualNote("v1", async () => permanent, store);
    expect(result).toEqual(permanent);
    expect(store.map.has("v1")).toBe(false); // stop retrying forever
  });

  it("passes the persisted fields to the submit fn", async () => {
    const store = fakeStore([rec("v1")]);
    let seen: Record<string, unknown> | null = null;
    await syncPendingManualNote(
      "v1",
      async (fields) => {
        seen = fields;
        return { ok: true };
      },
      store,
    );
    expect(seen).toEqual({ motiv: "durere" });
  });
});

describe("syncAllPendingManualNotes", () => {
  it("syncs successes, drops permanent rejects, keeps transient failures", async () => {
    const store = fakeStore([rec("v1"), rec("v2"), rec("v3")]);
    const result = await syncAllPendingManualNotes(
      async (visitId) =>
        visitId === "v2" ? transient : visitId === "v3" ? permanent : { ok: true },
      store,
    );
    expect(result.synced).toEqual(["v1"]);
    expect(result.rejected).toEqual([{ visitId: "v3", message: "deja o notă" }]);
    expect(store.map.has("v1")).toBe(false); // synced
    expect(store.map.has("v2")).toBe(true); // transient → kept
    expect(store.map.has("v3")).toBe(false); // permanent → cleared
  });
});
