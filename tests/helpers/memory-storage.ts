// In-memory stand-in for the Supabase Storage client (`storageAdmin`), for
// isolation tests that run where no storage is configured (CI's hermetic
// postgres has no Supabase). Covers the calls the app makes: createBucket,
// createSignedUploadUrl / uploadToSignedUrl (the browser's signed-URL path),
// list, remove, createSignedUrl, upload, download. A signed-upload token only
// works for the path it was issued for, like the real one.
//
// Use from a test file:
//   vi.mock("@/lib/storage/client", async (importOriginal) => {
//     const actual = await importOriginal<typeof import("@/lib/storage/client")>();
//     if (process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.SUPABASE_SECRET_KEY) return actual;
//     const { memoryStorage } = await import("../helpers/memory-storage");
//     return { ...actual, storageAdmin: memoryStorage() };
//   });
import type { SupabaseClient } from "@supabase/supabase-js";

type Result<T> = { data: T; error: null } | { data: null; error: { message: string } };
const ok = <T>(data: T): Result<T> => ({ data, error: null });
const fail = (message: string): Result<never> => ({ data: null, error: { message } });

export function memoryStorage(): SupabaseClient {
  const buckets = new Map<string, Map<string, Blob>>();
  const bucket = (name: string) => {
    let b = buckets.get(name);
    if (!b) buckets.set(name, (b = new Map()));
    return b;
  };

  const from = (name: string) => ({
    async createSignedUploadUrl(path: string) {
      return ok({ path, token: `memory-token:${path}`, signedUrl: `memory://${name}/${path}` });
    },
    async uploadToSignedUrl(path: string, token: string, body: Blob) {
      if (token !== `memory-token:${path}`) return fail("invalid signature");
      bucket(name).set(path, body);
      return ok({ path, fullPath: `${name}/${path}` });
    },
    async upload(path: string, body: Blob) {
      bucket(name).set(path, body);
      return ok({ path, fullPath: `${name}/${path}` });
    },
    async download(path: string) {
      const blob = bucket(name).get(path);
      return blob ? ok(blob) : fail("Object not found");
    },
    async list(prefix = "", options?: { limit?: number }) {
      const base = prefix ? `${prefix.replace(/\/$/, "")}/` : "";
      const names = [...bucket(name).keys()]
        .filter((p) => p.startsWith(base) && !p.slice(base.length).includes("/"))
        .map((p) => ({ name: p.slice(base.length), id: p }));
      return ok(names.slice(0, options?.limit ?? 100));
    },
    async remove(paths: string[]) {
      const removed = paths.filter((p) => bucket(name).delete(p));
      return ok(removed.map((p) => ({ name: p })));
    },
    async createSignedUrl(path: string) {
      return bucket(name).has(path)
        ? ok({ signedUrl: `memory://${name}/${path}` })
        : fail("Object not found");
    },
  });

  const storage = {
    async createBucket(name: string) {
      if (buckets.has(name)) return fail("The resource already exists");
      bucket(name);
      return ok({ name });
    },
    async getBucket(name: string) {
      return buckets.has(name) ? ok({ name }) : fail("Bucket not found");
    },
    from,
  };

  return { storage } as unknown as SupabaseClient;
}
