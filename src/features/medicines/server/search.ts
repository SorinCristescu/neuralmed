"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";

import type { MedicineHit } from "@/features/medicines/search-grouping";
import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";

// Medicines search (brief §6, §7.1): prefix + trigram over BOTH the
// commercial name and the DCI in one query — type "Tritace" and find the
// substance, type "ramipril" and find every brand. Same proven pattern as
// icd10.search (f_unaccent + pg_trgm). NEVER filtered by specialty (§2.8) —
// specialty only reorders (Phase G). Only ACTIVE medicines are prescribable.
//
// Supplements are structurally excluded: this query reads tier1.medicines
// only, and supplements live in a separate table with no FK (§8.2).

const searchSchema = z.object({
  q: z.string().trim().min(2).max(80),
  limit: z.number().int().min(1).max(50).optional(),
});

export type MedicinesSearchMeta = {
  source: "anmdmr";
  lastSyncAt: string | null; // ISO; attribution (§2.6 stale-is-visible)
};

export async function searchMedicines(
  params: z.infer<typeof searchSchema>,
): Promise<
  | { ok: true; data: { hits: MedicineHit[]; meta: MedicinesSearchMeta } }
  | { ok: false; error: { code: "VALIDATION"; message: string } }
> {
  const parsed = searchSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false,
      error: { code: "VALIDATION", message: "Căutare prea scurtă." },
    };
  }
  await getPracticeContext(); // members only; the nomenclature is shared
  return { ok: true, data: await queryMedicines(parsed.data.q, parsed.data.limit ?? 20) };
}

// Pure query core (no auth) — the testable seam, mirroring the repo's
// ...ForContext split. Dual-name search + attribution, reads tier1.medicines
// ONLY (supplements are a separate table, §8.2 — structurally unreachable).
export async function queryMedicines(
  q: string,
  limit: number,
): Promise<{ hits: MedicineHit[]; meta: MedicinesSearchMeta }> {
  const rows = await db1.execute(sql`
    SELECT cim_code, commercial_name, dci, concentration, pharm_form
    FROM tier1.medicines
    WHERE active = true
      AND (
        public.f_unaccent(commercial_name) ILIKE public.f_unaccent(CAST(${"%" + q + "%"} AS text))
        OR public.f_unaccent(coalesce(dci,'')) ILIKE public.f_unaccent(CAST(${"%" + q + "%"} AS text))
        OR public.f_unaccent(commercial_name) OPERATOR(public.%) public.f_unaccent(CAST(${q} AS text))
        OR public.f_unaccent(coalesce(dci,'')) OPERATOR(public.%) public.f_unaccent(CAST(${q} AS text))
      )
    ORDER BY
      (public.f_unaccent(commercial_name) ILIKE public.f_unaccent(CAST(${q + "%"} AS text))) DESC,
      (public.f_unaccent(coalesce(dci,'')) ILIKE public.f_unaccent(CAST(${q + "%"} AS text))) DESC,
      GREATEST(
        public.similarity(public.f_unaccent(commercial_name), public.f_unaccent(CAST(${q} AS text))),
        public.similarity(public.f_unaccent(coalesce(dci,'')), public.f_unaccent(CAST(${q} AS text)))
      ) DESC,
      commercial_name
    LIMIT ${limit}
  `);

  const hits = (
    rows as unknown as {
      cim_code: string;
      commercial_name: string;
      dci: string | null;
      concentration: string | null;
      pharm_form: string | null;
    }[]
  ).map((r) => ({
    cimCode: r.cim_code,
    commercialName: r.commercial_name,
    dci: r.dci,
    concentration: r.concentration,
    pharmForm: r.pharm_form,
  }));

  const [meta] = await db1.execute(sql`
    SELECT max(started_at) AS last_sync
    FROM tier1.med_sync_run
    WHERE source = 'anmdmr' AND outcome IN ('applied','unchanged')
  `) as unknown as { last_sync: Date | null }[];

  return {
    hits,
    meta: {
      source: "anmdmr",
      lastSyncAt: meta?.last_sync ? new Date(meta.last_sync).toISOString() : null,
    },
  };
}
