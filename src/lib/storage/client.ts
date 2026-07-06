import "server-only";

import { createClient } from "@supabase/supabase-js";

// Server-only Supabase client for Storage (TASK-021). Uses the secret key —
// full-privilege, so this module must never be imported from client code
// (`server-only` makes that a build error). Buckets are private; access from
// the app goes through practice-scoped server actions, and workers read via
// short-lived signed URLs.

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const secretKey = process.env.SUPABASE_SECRET_KEY;

if (!url || !secretKey) {
  throw new Error(
    "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set",
  );
}

export const storageAdmin = createClient(url, secretKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

export const FORM_UPLOADS_BUCKET = "form-uploads";
