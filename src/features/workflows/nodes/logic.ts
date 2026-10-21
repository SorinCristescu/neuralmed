import { z } from "zod";

import {
  conditionsSchema,
  EMPTY_CONDITIONS,
  fieldAt,
  matchesConditions,
  type Conditions,
} from "@/features/workflows/conditions";
import { defineNode, NodeError } from "@/features/workflows/registry";
import type { Item } from "@/features/workflows/types";

// Logic nodes (step 7): they reshape or route items and never touch the
// outside world. Conditions are resolved per item, so a rule's value may be
// an expression ("{{ $trigger.city }}").

const conditionsField = {
  key: "conditions",
  label: "Condiții",
  kind: "conditions" as const,
  expression: true,
};

export const filterNode = defineNode({
  type: "filter",
  label: "Filtru",
  category: "logic",
  description: "Păstrează doar elementele care îndeplinesc condițiile.",
  params: z.object({ conditions: conditionsSchema.default(EMPTY_CONDITIONS) }),
  fields: [conditionsField],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "none",
  async execute(ctx, items) {
    const now = ctx.scope().now;
    return {
      main: items.filter((it) => matchesConditions(ctx.params(it).conditions as Conditions, it, now)),
    };
  },
});

export const ifNode = defineNode({
  type: "if",
  label: "Dacă / Altfel",
  category: "logic",
  description: "Trimite fiecare element pe ramura „adevărat” sau „fals”.",
  params: z.object({ conditions: conditionsSchema.default(EMPTY_CONDITIONS) }),
  fields: [conditionsField],
  inputs: ["main"],
  outputs: ["true", "false"],
  portLabels: { true: "adevărat", false: "fals" },
  sideEffect: "none",
  async execute(ctx, items) {
    const now = ctx.scope().now;
    const out: { true: Item[]; false: Item[] } = { true: [], false: [] };
    for (const it of items) {
      out[matchesConditions(ctx.params(it).conditions as Conditions, it, now) ? "true" : "false"].push(it);
    }
    return out;
  },
});

const switchCases = (params: Record<string, unknown>) => {
  const cases = Array.isArray(params.cases) ? params.cases : [];
  return [...cases.map((_, i) => `case${i}`), "other"];
};

export const switchNode = defineNode({
  type: "switch",
  label: "Comutator",
  category: "logic",
  description: "Trimite fiecare element pe ramura valorii lui; restul merg pe „altele”.",
  params: z.object({
    value: z.unknown(),
    cases: z.array(z.string()).max(10).default([]),
  }),
  fields: [
    { key: "value", label: "Valoarea comparată", kind: "text", expression: true, placeholder: "{{ $json.status }}" },
    { key: "cases", label: "Ramuri (o valoare pe ramură)", kind: "list" },
  ],
  required: ["value"],
  inputs: ["main"],
  outputs: switchCases,
  sideEffect: "none",
  async execute(ctx, items) {
    const out: Record<string, Item[]> = Object.fromEntries(
      switchCases(ctx.node.params).map((p) => [p, [] as Item[]]),
    );
    for (const it of items) {
      const p = ctx.params(it);
      const idx = p.cases.findIndex((c) => c === String(p.value ?? ""));
      out[idx >= 0 ? `case${idx}` : "other"].push(it);
    }
    return out;
  },
});

export const setNode = defineNode({
  type: "set",
  label: "Setează câmpuri",
  category: "logic",
  description: "Adaugă, înlocuiește sau redenumește câmpuri, cu expresii.",
  params: z.object({
    fields: z
      .array(z.object({ name: z.string().trim().min(1).max(80), value: z.unknown() }))
      .max(50)
      .default([]),
    keepOthers: z.boolean().default(true),
  }),
  fields: [
    { key: "fields", label: "Câmpuri", kind: "keyvalue", expression: true },
    { key: "keepOthers", label: "Păstrează și celelalte câmpuri", kind: "boolean" },
  ],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "none",
  async execute(ctx, items) {
    return {
      main: items.map((it) => {
        const p = ctx.params(it);
        const base: Item = p.keepOthers ? { ...it } : {};
        for (const f of p.fields) base[f.name] = f.value;
        return base;
      }),
    };
  },
});

export const mergeNode = defineNode({
  type: "merge",
  label: "Îmbină",
  category: "logic",
  description: "Unește două fluxuri: unul după altul, sau potrivite după o cheie.",
  params: z.object({
    mode: z.enum(["append", "join"]).default("append"),
    keyA: z.string().optional(),
    keyB: z.string().optional(),
  }),
  fields: [
    {
      key: "mode",
      label: "Mod",
      kind: "select",
      options: [
        { value: "append", label: "Unul după altul" },
        { value: "join", label: "Potrivește după cheie" },
      ],
    },
    { key: "keyA", label: "Cheia din intrarea A", kind: "text", placeholder: "id" },
    { key: "keyB", label: "Cheia din intrarea B", kind: "text", placeholder: "practiceId" },
  ],
  inputs: ["a", "b"],
  outputs: ["main"],
  sideEffect: "none",
  async execute(ctx, _items, inputs) {
    const a = inputs.a ?? [];
    const b = inputs.b ?? [];
    const p = ctx.params();
    if (p.mode === "append") return { main: [...a, ...b] };
    if (!p.keyA || !p.keyB) throw new NodeError(`„${ctx.node.name}”: alegeți cheile de potrivire.`);
    const index = new Map<string, Item[]>();
    for (const it of b) {
      const k = String(fieldAt(it, p.keyB) ?? "");
      index.set(k, [...(index.get(k) ?? []), it]);
    }
    return {
      main: a.flatMap((it) => (index.get(String(fieldAt(it, p.keyA!) ?? "")) ?? []).map((m) => ({ ...it, ...m }))),
    };
  },
});

export const dedupeNode = defineNode({
  type: "dedupe",
  label: "Elimină duplicate",
  category: "logic",
  description: "Păstrează primul element pentru fiecare valoare a unui câmp.",
  params: z.object({ field: z.string().optional() }),
  fields: [{ key: "field", label: "Câmp (gol = elementul întreg)", kind: "text", placeholder: "email" }],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "none",
  async execute(ctx, items) {
    const { field } = ctx.params();
    const seen = new Set<string>();
    return {
      main: items.filter((it) => {
        const k = field ? String(fieldAt(it, field) ?? "").toLowerCase() : JSON.stringify(it);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      }),
    };
  },
});

export const sortLimitNode = defineNode({
  type: "sort-limit",
  label: "Sortează / Limitează",
  category: "logic",
  description: "Ordonează elementele după un câmp și păstrează primele N.",
  params: z.object({
    field: z.string().optional(),
    dir: z.enum(["asc", "desc"]).default("asc"),
    limit: z.coerce.number().int().min(1).max(5000).optional(),
  }),
  fields: [
    { key: "field", label: "Câmp", kind: "text" },
    {
      key: "dir",
      label: "Ordine",
      kind: "select",
      options: [
        { value: "asc", label: "Crescător" },
        { value: "desc", label: "Descrescător" },
      ],
    },
    { key: "limit", label: "Păstrează primele", kind: "number" },
  ],
  inputs: ["main"],
  outputs: ["main"],
  sideEffect: "none",
  async execute(ctx, items) {
    const p = ctx.params();
    let out = [...items];
    if (p.field) {
      const f = p.field;
      const sign = p.dir === "asc" ? 1 : -1;
      out.sort((x, y) => {
        const a = fieldAt(x, f);
        const b = fieldAt(y, f);
        if (a === b) return 0;
        if (a === undefined || a === null) return 1;
        if (b === undefined || b === null) return -1;
        const na = Number(a);
        const nb = Number(b);
        const cmp = Number.isFinite(na) && Number.isFinite(nb) ? na - nb : String(a).localeCompare(String(b), "ro");
        return cmp * sign;
      });
    }
    if (p.limit) out = out.slice(0, p.limit);
    return { main: out };
  },
});
