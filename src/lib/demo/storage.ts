import "server-only";

import { isDemo } from "@/lib/demo/mode";
import { storageAdmin } from "@/lib/storage/client";

// Demo storage (docs/plans/cabinet-demo.md). Shared files live under
// `demo-blueprint/` in DEMO_BUCKET and survive the reset; every cabinet's own
// files (recordings, uploaded documents) are deleted nightly.

export const DEMO_BUCKET = "demo-assets";
export const DEMO_BLUEPRINT_PREFIX = "demo-blueprint";

const CABINET_BUCKETS = ["visit-recordings", "lab-documents", "form-uploads"];

async function removePrefix(bucket: string, prefix: string): Promise<number> {
  let removed = 0;
  for (;;) {
    const { data, error } = await storageAdmin.storage.from(bucket).list(prefix, { limit: 100 });
    if (error || !data || data.length === 0) return removed;
    const files = data.filter((d) => d.id).map((d) => `${prefix ? `${prefix}/` : ""}${d.name}`);
    const folders = data.filter((d) => !d.id).map((d) => `${prefix ? `${prefix}/` : ""}${d.name}`);
    for (const f of folders) removed += await removePrefix(bucket, f);
    if (files.length > 0) {
      await storageAdmin.storage.from(bucket).remove(files);
      removed += files.length;
    }
    if (files.length === 0) return removed;
  }
}

/** Delete every cabinet file in the demo buckets. Refuses outside the demo. */
export async function purgeDemoStorage(): Promise<{ removed: number }> {
  if (!isDemo()) throw new Error("[demo-reset] refused: not the demo deployment");
  let removed = 0;
  for (const bucket of CABINET_BUCKETS) {
    const { data } = await storageAdmin.storage.from(bucket).list("", { limit: 1000 });
    for (const top of data ?? []) {
      if (top.name === DEMO_BLUEPRINT_PREFIX) continue;
      removed += top.id
        ? (await storageAdmin.storage.from(bucket).remove([top.name]), 1)
        : await removePrefix(bucket, top.name);
    }
  }
  return { removed };
}
