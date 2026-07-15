"use server";

import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";
import { medicineRcp } from "@/lib/db/tier1/schema";

// RCP retrieval (brief §9) — physician-initiated lookup of ONE medicine's
// official §4.5 interaction text, VERBATIM. This is retrieval, never
// interpretation (§2.11): the stored slice is returned unmodified, and the
// function takes exactly ONE cim_code — there is structurally no way to
// cross-reference two medicines (§2.12). No LLM, no ranking, no highlighting.

const schema = z.object({ cimCode: z.string().trim().min(1).max(40) });

export type RcpView = {
  cimCode: string;
  rcpUrl: string;
  rcpVersion: string; // ISO date
  sliceOk: boolean;
  section45: string | null; // verbatim; null when slice_ok = false
};

export async function getCurrentRcp(
  params: z.infer<typeof schema>,
): Promise<{ ok: true; data: RcpView | null } | { ok: false }> {
  const parsed = schema.safeParse(params);
  if (!parsed.success) return { ok: false };
  await getPracticeContext(); // members only
  return { ok: true, data: await queryCurrentRcp(parsed.data.cimCode) };
}

// Pure query core (no auth) — the testable seam. Takes exactly ONE cim_code:
// there is structurally no way to cross-reference two medicines (§2.12).
export async function queryCurrentRcp(cimCode: string): Promise<RcpView | null> {
  const [row] = await db1
    .select({
      cimCode: medicineRcp.cimCode,
      rcpUrl: medicineRcp.rcpUrl,
      rcpVersion: medicineRcp.rcpVersion,
      sliceOk: medicineRcp.sliceOk,
      section45: medicineRcp.section45,
    })
    .from(medicineRcp)
    .where(
      and(eq(medicineRcp.cimCode, cimCode), isNull(medicineRcp.supersededAt)),
    )
    .limit(1);

  if (!row) return null;
  return {
    cimCode: row.cimCode,
    rcpUrl: row.rcpUrl,
    rcpVersion: row.rcpVersion,
    sliceOk: row.sliceOk,
    // Verbatim (§9.4): returned exactly as stored, no post-processing.
    section45: row.sliceOk ? row.section45 : null,
  };
}
