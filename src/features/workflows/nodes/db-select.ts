import { z } from "zod";

import { conditionsSchema, EMPTY_CONDITIONS, type Conditions } from "@/features/workflows/conditions";
import { defineNode } from "@/features/workflows/registry";
import { getSource, SOURCES } from "@/features/workflows/sources";
import { MAX_ROWS, selectRows } from "@/features/workflows/sources/query";
import type { Item } from "@/features/workflows/types";

// "Caută în baza de date": one search over a whitelisted platform source
// (step 6). By default it searches once; "pentru fiecare element" repeats
// the search per incoming item (e.g. look up the cabinet of each event).
export const dbSelect = defineNode({
  type: "db.select",
  label: "Caută în baza de date",
  category: "data",
  description: "Citește rânduri dintr-o sursă a platformei (clienți, cereri demo, listă cold…), cu filtre.",
  params: z.object({
    source: z.string().refine((k) => !!getSource(k), "sursă necunoscută"),
    conditions: conditionsSchema.default(EMPTY_CONDITIONS),
    sortKey: z.string().optional(),
    sortDir: z.enum(["asc", "desc"]).default("desc"),
    limit: z.coerce.number().int().min(1).max(MAX_ROWS).default(100),
    perItem: z.boolean().default(false),
  }),
  fields: [
    {
      key: "source",
      label: "Sursă",
      kind: "source",
      options: SOURCES.map((s) => ({ value: s.key, label: s.label })),
    },
    { key: "conditions", label: "Filtre", kind: "conditions", expression: true },
    { key: "sortKey", label: "Sortează după", kind: "select", optionsFrom: "source-columns" },
    {
      key: "sortDir",
      label: "Ordine",
      kind: "select",
      options: [
        { value: "desc", label: "Descrescător" },
        { value: "asc", label: "Crescător" },
      ],
    },
    { key: "limit", label: "Maximum rânduri", kind: "number", help: `Cel mult ${MAX_ROWS}.` },
    {
      key: "perItem",
      label: "Caută pentru fiecare element primit",
      kind: "boolean",
      help: "Altfel, se face o singură căutare, cu primul element.",
    },
  ],
  required: ["source"],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "none",
  async execute(ctx, items) {
    const inputs: Item[] = items.length ? items : [{}];
    const runFor = ctx.params(inputs[0]).perItem ? inputs : [inputs[0]];
    const out: Item[] = [];
    for (const item of runFor) {
      const p = ctx.params(item);
      const source = getSource(p.source)!;
      const rows = await selectRows(
        source,
        {
          conditions: p.conditions as Conditions,
          sort: p.sortKey ? { key: p.sortKey, dir: p.sortDir } : undefined,
          limit: Math.min(p.limit, MAX_ROWS - out.length),
        },
        ctx.scope().now,
      );
      out.push(...rows);
      if (out.length >= MAX_ROWS) break;
    }
    return { main: out };
  },
});
