import { generateInvoicesForPractice } from "@/features/billing/server/invoices";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";

import { inngest } from "./client";
import { notReceptionTestPractice } from "@/features/reception-lab/testCabinet";

// Daily invoice draft job (TASK-066, FR-026). Per practice, draft an invoice
// for every confirmed-visit appointment that doesn't have one yet. tier2 RLS
// forbids a cross-practice sweep, so this enumerates practices from tier1 and
// generates per practice (the year comes from the run date).

export async function runInvoiceGeneration(
  now: Date = new Date(),
): Promise<{ created: number }> {
  const year = now.getUTCFullYear();
  const rows = await db1
    .select({ id: practices.id })
    .from(practices)
    .where(notReceptionTestPractice);
  let created = 0;
  for (const p of rows) {
    try {
      const r = await generateInvoicesForPractice(p.id, year);
      created += r.created;
    } catch (err) {
      console.error(
        `[invoices] generation failed for practice ${p.id}:`,
        err instanceof Error ? err.message : err,
      );
    }
  }
  return { created };
}

export const generateInvoices = inngest.createFunction(
  { id: "generate-invoices", triggers: [{ cron: "0 2 * * *" }] }, // daily 02:00
  async ({ step }) => {
    const result = await step.run("generate-invoices", () => runInvoiceGeneration());
    return { ok: true, ...result };
  },
);
