import { describe, expect, it } from "vitest";

import { productionDatabaseVars, refuseProductionDatabase } from "@/lib/db/production-guard";
import { assertDemoDatabase } from "@/lib/demo/mode";

// Test data never goes to production: the seeders and the isolation / e2e
// suites refuse when any connection points at the production project.

const PROD = "postgresql://postgres.tckhftermzbfttpnyxhx:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres";
const DEMO = "postgresql://postgres.pbwtfqwztsqeqxikpgge:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres";
const LOCAL = "postgresql://tier1_worker:ci@localhost:5432/postgres";

describe("production guard", () => {
  it("names every variable that points at production", () => {
    expect(
      productionDatabaseVars({
        DATABASE_URL_TIER1: PROD,
        DATABASE_URL_TIER2: LOCAL,
        NEXT_PUBLIC_SUPABASE_URL: "https://tckhftermzbfttpnyxhx.supabase.co",
      }),
    ).toEqual(["DATABASE_URL_TIER1", "NEXT_PUBLIC_SUPABASE_URL"]);
  });

  it("🔴 refuses a seeder or test run on production, and says which variable", () => {
    expect(() => refuseProductionDatabase("seed-appointments.ts", { DATABASE_URL_ADMIN: PROD })).toThrow(
      /seed-appointments\.ts .*PRODUCȚIE \(DATABASE_URL_ADMIN\)/,
    );
  });

  it("lets local, CI and demo databases through", () => {
    expect(() => refuseProductionDatabase("x", { DATABASE_URL_TIER1: LOCAL, DATABASE_URL_TIER2: DEMO })).not.toThrow();
    expect(() => refuseProductionDatabase("x", {})).not.toThrow();
  });

  it("honours an extra production ref", () => {
    expect(productionDatabaseVars({ PROD_SUPABASE_REFS: "abc123", DATABASE_URL: "postgres://db.abc123.x" })).toEqual([
      "DATABASE_URL",
    ]);
  });

  it("is the same rule the demo deployment boots with", () => {
    expect(() => assertDemoDatabase({ DEMO_MODE: "1", DATABASE_URL_TIER2: PROD })).toThrow(/DATABASE_URL_TIER2/);
    expect(() => assertDemoDatabase({ DEMO_MODE: "1", DATABASE_URL_TIER2: DEMO })).not.toThrow();
  });
});
