import { describe, expect, it } from "vitest";

import { productionWriteRefusal } from "@/lib/db/production-guard";

// A one-off script that writes (the launch cleanup, #16) runs on production
// only with an explicit confirmation naming the production project.

const PROD = { DATABASE_URL_ADMIN: "postgres://postgres@db.tckhftermzbfttpnyxhx.supabase.co:5432/postgres" };
const DEMO = { DATABASE_URL_ADMIN: "postgres://postgres@db.pbwtfqwztsqeqxikpgge.supabase.co:5432/postgres" };

describe("productionWriteRefusal", () => {
  it("lets a dry run read production: it writes nothing", () => {
    expect(productionWriteRefusal("curățarea", [], PROD)).toBeNull();
  });

  it("refuses --apply on production without the confirmation", () => {
    expect(productionWriteRefusal("curățarea", ["--apply"], PROD)).toMatch(/--confirma-productia=tckhftermzbfttpnyxhx/);
  });

  it("refuses a confirmation that names another project", () => {
    expect(productionWriteRefusal("curățarea", ["--apply", "--confirma-productia=pbwtfqwztsqeqxikpgge"], PROD)).not.toBeNull();
  });

  it("runs on production with the exact confirmation", () => {
    expect(productionWriteRefusal("curățarea", ["--apply", "--confirma-productia=tckhftermzbfttpnyxhx"], PROD)).toBeNull();
  });

  it("needs no confirmation away from production", () => {
    expect(productionWriteRefusal("curățarea", ["--apply"], DEMO)).toBeNull();
  });
});
