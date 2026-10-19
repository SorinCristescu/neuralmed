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

// Scanned/photographed lab reports (PDF/image) attached to patient records —
// PHI. Private bucket; paths are {practiceId}/{patientId}/{documentId}.{ext}
// and every read resolves through the RLS-guarded tier2.lab_documents row
// (0056). Created lazily by ensureLabDocsBucket() on first upload.
export const LAB_DOCS_BUCKET = "lab-documents";

let labDocsBucketReady = false;

// Idempotent create-if-missing, so no manual Supabase console step stands
// between a fresh environment and the first upload. Private by default;
// "already exists" is success.
export async function ensureLabDocsBucket(): Promise<void> {
  if (labDocsBucketReady) return;
  const { error } = await storageAdmin.storage.createBucket(LAB_DOCS_BUCKET, {
    public: false,
  });
  if (error && !/already exists/i.test(error.message)) throw error;
  labDocsBucketReady = true;
}

// NeuralMed agent releases (docs/cnas-agent-protocol.md §9): installers,
// update binaries and latest.json. Private; written by the release workflow
// (scripts/agent-release), read only through the App with short signed URLs.
export const AGENT_RELEASES_BUCKET = "agent-releases";
