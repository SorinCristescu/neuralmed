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
  const ctx = await getPracticeContext(); // members only; the nomenclature is shared
  return {
    ok: true,
    data: await queryMedicines(parsed.data.q, parsed.data.limit ?? 20, {
      practiceId: ctx.practiceId,
      physicianId: ctx.memberId,
    }),
  };
}

// Optional per-caller ranking context (brief §7.4). Affects ORDER only — the
// WHERE clause NEVER references it, so search always returns the full
// nomenclator regardless of specialty (§2.8, asserted in tests).
export type RankContext = {
  practiceId: string;
  physicianId: string | null;
  specialty?: string | null;
};

// Pure query core (no auth) — the testable seam, mirroring the repo's
// ...ForContext split. Dual-name search + attribution, reads tier1.medicines
// ONLY (supplements are a separate table, §8.2 — structurally unreachable).
export async function queryMedicines(
  q: string,
  limit: number,
  rank?: RankContext,
): Promise<{ hits: MedicineHit[]; meta: MedicinesSearchMeta }> {
  // Formulary/specialty ranking signals, LEFT JOINed so they only reorder —
  // a medicine absent from the formulary still ranks (its signals are 0).
  const practiceId = rank?.practiceId ?? null;
  const physicianId = rank?.physicianId ?? null;
  const specialty = rank?.specialty ?? null;
  const rows = await db1.execute(sql`
    SELECT m.cim_code, m.commercial_name, m.dci, m.concentration, m.pharm_form
    FROM tier1.medicines m
    LEFT JOIN tier1.practice_formulary f
      ON f.cim_code = m.cim_code
     AND f.practice_id = ${practiceId}::uuid
     AND (f.physician_id = ${physicianId}::uuid OR f.physician_id IS NULL)
    LEFT JOIN tier1.medicine_specialty_hint h
      ON h.cim_code = m.cim_code AND h.specialty = ${specialty}
    WHERE m.active = true
      AND (
        public.f_unaccent(m.commercial_name) ILIKE public.f_unaccent(CAST(${"%" + q + "%"} AS text))
        OR public.f_unaccent(coalesce(m.dci,'')) ILIKE public.f_unaccent(CAST(${"%" + q + "%"} AS text))
        OR public.f_unaccent(m.commercial_name) OPERATOR(public.%) public.f_unaccent(CAST(${q} AS text))
        OR public.f_unaccent(coalesce(m.dci,'')) OPERATOR(public.%) public.f_unaccent(CAST(${q} AS text))
      )
    GROUP BY m.cim_code, m.commercial_name, m.dci, m.concentration, m.pharm_form
    ORDER BY
      -- Curation first, then learned usage, then the specialty hint, then
      -- text relevance. Ranking only — never a filter (§2.8).
      bool_or(f.pinned) DESC NULLS LAST,
      coalesce(max(f.use_count), 0) DESC,
      coalesce(max(h.weight), 0) DESC,
      (public.f_unaccent(m.commercial_name) ILIKE public.f_unaccent(CAST(${q + "%"} AS text))) DESC,
      (public.f_unaccent(coalesce(m.dci,'')) ILIKE public.f_unaccent(CAST(${q + "%"} AS text))) DESC,
      GREATEST(
        public.similarity(public.f_unaccent(m.commercial_name), public.f_unaccent(CAST(${q} AS text))),
        public.similarity(public.f_unaccent(coalesce(m.dci,'')), public.f_unaccent(CAST(${q} AS text)))
      ) DESC,
      m.commercial_name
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
