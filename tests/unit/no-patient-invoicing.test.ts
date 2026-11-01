import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// 7.10: cabinets no longer invoice patients. Nothing may read or write
// tier1.invoices except the offboarding export (the safety copy before the
// DROP); the financial reports went in 7.11. Once the DROP lands, this list
// empties.

const STILL_ALLOWED = new Set([
  "src/lib/db/tier1/schema.ts",
  "scripts/export-practice-offboarding.mts",
]);

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "cnas" ? [] : files(path);
    return /\.(ts|tsx|mts)$/.test(name) ? [path] : [];
  });
}

const READS_INVOICES = [
  /tier1\.invoices\b/,
  /import \{[^}]*\binvoices\b[^}]*\} from "@\/lib\/db\/tier1\/schema"/,
  /from "@\/features\/billing\/server\/(invoices|invoiceViews|invoiceActions|optimization)"/,
];

describe("patient invoicing is gone (7.10)", () => {
  it("only the offboarding export still touches tier1.invoices", () => {
    const offenders = [...files("src"), ...files("scripts")]
      .filter((f) => !STILL_ALLOWED.has(f))
      .filter((f) => READS_INVOICES.some((re) => re.test(readFileSync(f, "utf8"))));
    expect(offenders).toEqual([]);
  });

  it("the daily invoice job is not registered", () => {
    expect(readFileSync("src/app/api/inngest/route.ts", "utf8")).not.toContain("generateInvoices");
  });

  it("the doctor's assistant has no invoice tool", () => {
    expect(readFileSync("src/features/assistant/server/agent.ts", "utf8")).not.toContain("getBillingStatus");
  });
});
