import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Server-only Supabase client for Storage (TASK-021). Uses the secret key —
// full-privilege, so this module must never be imported from client code
// (`server-only` makes that a build error). Buckets are private; access from
// the app goes through practice-scoped server actions, and workers read via
// short-lived signed URLs.
//
// Initialization is LAZY (first property access), so merely importing a
// module that uses storage does not demand the env vars — CI and builds
// without Supabase credentials stay green; only code paths that actually
// touch storage require them.

let client: SupabaseClient | null = null;

function getClient(): SupabaseClient {
  if (client) return client;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secretKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set",
    );
  }
  client = createClient(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

export const storageAdmin: SupabaseClient = new Proxy({} as SupabaseClient, {
  get(_target, prop) {
    const real = getClient();
    const value = real[prop as keyof SupabaseClient];
    return typeof value === "function" ? value.bind(real) : value;
  },
});

export const FORM_UPLOADS_BUCKET = "form-uploads";

// Raw medicines-source snapshots (XLSX/PDF) — the provenance record required
// by docs/brief-medicines-db.md §11. Private bucket, created manually.
export const MED_SNAPSHOTS_BUCKET = "med-snapshots";
