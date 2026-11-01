import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// 7.10: cabinets no longer invoice patients. Step 1 removed every reader and
// writer, 7.11 the financial reports, and 0139 dropped tier1.invoices after a
// read-only export. Nothing in src/ or scripts/ may name the table again.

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
  it("nothing touches tier1.invoices", () => {
    const offenders = [...files("src"), ...files("scripts")].filter((f) =>
      READS_INVOICES.some((re) => re.test(readFileSync(f, "utf8"))),
    );
    expect(offenders).toEqual([]);
  });

  it("migration 0139 drops the table", () => {
    expect(
      readFileSync("db/migrations/0139_drop_invoices.sql", "utf8"),
    ).toMatch(/^DROP TABLE IF EXISTS tier1\.invoices;$/m);
  });

  it("the daily invoice job is not registered", () => {
    expect(readFileSync("src/app/api/inngest/route.ts", "utf8")).not.toContain(
      "generateInvoices",
    );
  });

  it("the doctor's assistant has no invoice tool", () => {
    expect(
      readFileSync("src/features/assistant/server/agent.ts", "utf8"),
    ).not.toContain("getBillingStatus");
  });
});
