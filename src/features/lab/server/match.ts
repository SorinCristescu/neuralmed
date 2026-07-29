import "server-only";

import { sql } from "drizzle-orm";

import { db1 } from "@/lib/db/tier1/client";

// Nomenclator matching (tier1.lab_tests, 0029): links an extracted test name
// to the catalogue so the same analysis is one series across bulletins.
//
// Deliberately DETERMINISTIC CODE, not the model: giving Claude 1,541
// catalogue names would cost tokens and invite a half-read value to be
// "helpfully" coerced onto a plausible entry. word_similarity over the
// existing unaccent+trigram index is auditable and cannot hallucinate — and
// below the threshold the honest outcome is UNLINKED (labTestRef null), which
// is the already-supported free-text case, not a failure.
//
// strict_word_similarity, and specifically not the plain variants — both
// fail on real bulletins, in ways the first live Synevo document proved:
//   similarity()            punishes the length gap between the printed short
//                           form („Hemoglobină") and the catalogue's verbose
//                           portal name — everything misses;
//   word_similarity()       ignores word boundaries, so a short query INSIDE
//                           an unrelated word scores 1.0 — it linked „Urea"
//                           to „Mycoplasma/Ureaplasma cultură" and „Potasiu
//                           seric" to „Potasiu lichid puncție".
// strict_word_similarity scores against whole-word extents, which keeps the
// short-vs-verbose tolerance without the substring trap.

// Two gates, both learned from the first REAL Synevo bulletin:
//
//  THRESHOLD — the floor. 0.75 rejects one-character confusions
//  („Colesterol HDL" vs the catalogue's „Colesterol LDL" scores ~0.73) and
//  partial-extent matches („Magneziu seric" vs „Magneziu intracelular").
//
//  MARGIN — the ambiguity guard. A single word contained verbatim in many
//  names scores a perfect 1.0 against ALL of them (urine-strip „densitate"
//  matched „…densitate înaltă" in both HDL and LDL); no floor catches a
//  perfect-but-meaningless score. What distinguishes those from a GOOD
//  perfect match („TSH" → the one TSH entry) is uniqueness: if the runner-up
//  is within MARGIN of the best, the name is ambiguous and we refuse to
//  choose. A missed link is free text the doctor still confirms; a wrong
//  link corrupts a patient's series. Prefer misses.
export const MATCH_THRESHOLD = 0.75;
export const MATCH_MARGIN = 0.1;

export type CatalogueMatch = { id: string; name: string; score: number };

export async function matchLabTest(
  printedName: string,
  opts: { preferLab?: string } = {},
): Promise<CatalogueMatch | null> {
  const name = printedName.trim();
  if (name.length < 2) return null;

  // The bulletin's issuing lab maps onto catalogue sources: a Synevo
  // bulletin matches against Synevo's own naming FIRST, and only falls back
  // to the whole catalogue when that yields nothing above threshold. Two
  // passes, not a combined ORDER BY — source-first ordering would let a weak
  // same-source hit shadow a strong cross-source one.
  const lab = opts.preferLab?.toLowerCase() ?? "";
  const preferredSource = lab.includes("synevo")
    ? "synevo"
    : lab.includes("medlife")
      ? "medlife"
      : null;

  const bestIn = async (source: string | null): Promise<CatalogueMatch | null> => {
    // Rung 1: exact match on the normalized full name. Semantically
    // unambiguous even when superstring siblings exist — „Colesterol LDL"
    // printed on the bulletin IS the catalogue's „Colesterol LDL", however
    // similar „Colesterol LDL oxidat" scores. Without this fast path the
    // margin gate below would refuse exactly the safest links.
    const exact = (await db1.execute(sql`
      select id, name from tier1.lab_tests
      where active = true
        and (${source}::text is null or source = ${source})
        and lower(public.f_unaccent(name)) = lower(public.f_unaccent(${name}))
      limit 1
    `)) as unknown as { id: string; name: string }[];
    if (exact[0]) return { id: exact[0].id, name: exact[0].name, score: 1 };

    // Rung 2: fuzzy. Everything from the extensions is schema-qualified
    // (`public.…`) — the worker role's search_path does not include public,
    // exactly like the 0029 index (`public.f_unaccent`, `public.gin_trgm_ops`).
    // Top TWO, because the runner-up's score is what decides ambiguity; the
    // LENGTH GUARD stops a short printed word claiming a much longer
    // catalogue name whose extra words it cannot vouch for (urine-strip
    // „densitate" scored a perfect extent inside „HDL Colesterol
    // (Lipoproteine cu densitate înaltă)" — a wrong specimen, wrong analyte).
    const rows = (await db1.execute(sql`
      select id, name,
             public.strict_word_similarity(public.f_unaccent(${name}), public.f_unaccent(name)) as score
      from tier1.lab_tests
      where active = true
        and (${source}::text is null or source = ${source})
        and length(name) <= ${2 * name.length + 6}
      order by score desc, length(name) asc
      limit 2
    `)) as unknown as { id: string; name: string; score: number }[];
    const best = rows[0];
    if (!best || Number(best.score) < MATCH_THRESHOLD) return null;
    const runnerUp = rows[1] ? Number(rows[1].score) : 0;
    if (Number(best.score) - runnerUp < MATCH_MARGIN) return null; // ambiguous
    return { id: best.id, name: best.name, score: Number(best.score) };
  };

  if (preferredSource) {
    const preferred = await bestIn(preferredSource);
    if (preferred) return preferred;
  }
  return bestIn(null);
}
