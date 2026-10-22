// Which database connections point at PRODUCTION. One rule for every place
// that must never write there: the demo deployment (lib/demo/mode.ts), the
// test-data seeders (scripts/lib/refuse-production.ts) and the isolation /
// e2e suites (vitest.isolation.config.ts).
//
// Why it exists: seeders and local test runs once wrote into production
// through .env.local — ~2,900 test cabinets, and seeded appointments whose
// reminders went out through Twilio at real cost (2026-10-22).
//
// No `server-only`: scripts and the vitest config load it outside Next.

type Env = Record<string, string | undefined>;

/** Every variable that can carry a database or Supabase project address. */
export const DATABASE_ENV_VARS = [
  "DATABASE_URL",
  "DATABASE_URL_TIER1",
  "DATABASE_URL_TIER2",
  "DATABASE_URL_AUDIT",
  "DATABASE_URL_ADMIN",
  "NEXT_PUBLIC_SUPABASE_URL",
] as const;

/** Supabase project refs of production (override: PROD_SUPABASE_REFS). */
export function productionRefs(env: Env = process.env): string[] {
  return (env.PROD_SUPABASE_REFS ?? "tckhftermzbfttpnyxhx")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The names of the variables in `env` that point at production. */
export function productionDatabaseVars(env: Env = process.env): string[] {
  const refs = productionRefs(env);
  return DATABASE_ENV_VARS.filter((key) => {
    const value = env[key] ?? "";
    return refs.some((ref) => value.includes(ref));
  });
}

/** Throws, naming the variables, when any connection points at production. */
export function refuseProductionDatabase(what: string, env: Env = process.env): void {
  const vars = productionDatabaseVars(env);
  if (vars.length === 0) return;
  throw new Error(
    `Refuz: ${what} nu rulează pe baza de date de PRODUCȚIE (${vars.join(", ")}). ` +
      "Folosiți o bază de test (de ex. cea locală sau demo).",
  );
}
