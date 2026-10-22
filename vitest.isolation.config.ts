import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

import { refuseProductionDatabase } from "./src/lib/db/production-guard";

// Isolation tests hit a REAL database (FR-032; CI-blocking). Env comes from
// the environment (CI service container) or .env.local (local runs) — never
// the inert dummies the unit config uses.
function loadEnvLocal(): Record<string, string> {
  const path = fileURLToPath(new URL("./.env.local", import.meta.url));
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m && !process.env[m[1]]) out[m[1]] = m[2];
  }
  return out;
}

const testEnv = loadEnvLocal();

// These suites create cabinets, patients and appointments by the thousand.
// Run once against production through .env.local, they left ~2,900 test
// cabinets there (2026-10-22). Refuse before a single test starts.
refuseProductionDatabase("Testele de izolare / e2e", { ...process.env, ...testEnv });

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(
        new URL("./tests/server-only-stub.ts", import.meta.url),
      ),
    },
  },
  test: {
    // e2e specs share the live-DB harness (mocked Twilio + mocked model).
    include: ["tests/isolation/**/*.test.ts", "tests/e2e/**/*.spec.ts"],
    // The reference data real databases get from scripts (ICD-10,
    // specialties, terminology): CI's postgres has only the migrations.
    globalSetup: ["./tests/helpers/reference-data.ts"],
    env: testEnv,
    testTimeout: 30_000,
    // DB tests share tables — no parallel files.
    fileParallelism: false,
  },
});
