"use server";

import { sql } from "drizzle-orm";
import { z } from "zod";

import { getPracticeContext } from "@/lib/auth/context";
import { db1 } from "@/lib/db/tier1/client";

// icd10.search (TASK-028, NFR < 150 ms): trigram match on the Romanian
// label + prefix match on the code. This is the ONLY source the icd10
// safety-typed fields accept — the AI proposes search terms, a human picks
// a row from here (PRD § FormSchema).

const searchSchema = z.object({
  q: z.string().trim().min(2).max(80),
  limit: z.number().int().min(1).max(50).optional(),
});

export type Icd10Hit = { code: string; labelRo: string };

export async function searchIcd10(params: z.infer<typeof searchSchema>) {
  const parsed = searchSchema.safeParse(params);
  if (!parsed.success) {
    return {
      ok: false as const,
      error: { code: "VALIDATION" as const, message: "Căutare prea scurtă." },
    };
  }
  await getPracticeContext(); // members only; the nomenclature itself is shared

  const q = parsed.data.q;
  const limit = parsed.data.limit ?? 20;
  // Prefix hits (code or label start) rank above trigram similarity.
  const rows = await db1.execute(sql`
    SELECT code, label_ro
    FROM tier1.icd10_codes
    WHERE code ILIKE ${q + "%"}
       OR public.f_unaccent(label_ro) ILIKE public.f_unaccent(CAST(${"%" + q + "%"} AS text))
       OR public.f_unaccent(label_ro) OPERATOR(public.%) public.f_unaccent(CAST(${q} AS text))
    ORDER BY
      (code ILIKE ${q + "%"}) DESC,
      (public.f_unaccent(label_ro) ILIKE public.f_unaccent(CAST(${q + "%"} AS text))) DESC,
      public.similarity(public.f_unaccent(label_ro), public.f_unaccent(CAST(${q} AS text))) DESC,
      code
    LIMIT ${limit}
  `);

  return {
    ok: true as const,
    data: {
      hits: (rows as unknown as { code: string; label_ro: string }[]).map(
        (r) => ({ code: r.code, labelRo: r.label_ro }),
      ) as Icd10Hit[],
    },
  };
}
