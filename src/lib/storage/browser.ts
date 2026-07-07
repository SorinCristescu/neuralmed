import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Browser-side Supabase client, used ONLY for uploadToSignedUrl — every path
// and token comes from a server action that has already enforced tenancy and
// role. No session is kept: signed upload URLs are self-authorizing.
//
// Lazy so modules importing it can still be evaluated without the public env
// vars (CI builds).
let client: SupabaseClient | null = null;

export function storageBrowser(): SupabaseClient {
  return (client ??= createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  ));
}
