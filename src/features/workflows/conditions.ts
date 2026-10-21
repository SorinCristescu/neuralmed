import { z } from "zod";

// The condition model shared by "Caută în baza de date" (turned into SQL in
// sources/) and "Filtru" (evaluated on items). Structured on purpose: staff
// pick a column, an operator and a value; nobody types SQL.

export type ColumnType = "text" | "number" | "date" | "boolean" | "enum";

export const OPS_BY_TYPE = {
  text: ["eq", "neq", "contains", "starts_with", "in", "empty", "not_empty"],
  number: ["eq", "neq", "gt", "gte", "lt", "lte", "empty", "not_empty"],
  date: ["before", "after", "within_last_days", "older_than_days", "empty", "not_empty"],
  boolean: ["is_true", "is_false"],
  enum: ["eq", "neq", "in", "not_in", "empty", "not_empty"],
} as const satisfies Record<ColumnType, readonly string[]>;

export const ALL_OPS = [
  "eq", "neq", "contains", "starts_with", "in", "not_in", "empty", "not_empty",
  "gt", "gte", "lt", "lte", "before", "after", "within_last_days", "older_than_days",
  "is_true", "is_false",
] as const;
export type Op = (typeof ALL_OPS)[number];

export const OP_LABEL: Record<Op, string> = {
  eq: "este",
  neq: "nu este",
  contains: "conține",
  starts_with: "începe cu",
  in: "este unul dintre",
  not_in: "nu este unul dintre",
  empty: "este gol",
  not_empty: "nu este gol",
  gt: ">",
  gte: "≥",
  lt: "<",
  lte: "≤",
  before: "înainte de",
  after: "după",
  within_last_days: "în ultimele N zile",
  older_than_days: "mai vechi de N zile",
  is_true: "da",
  is_false: "nu",
};

/** Operators that take no value. */
export const UNARY: ReadonlySet<Op> = new Set(["empty", "not_empty", "is_true", "is_false"]);

const combinator = z.enum(["and", "or"]);
const ruleSchema = z.object({
  column: z.string().min(1).max(120),
  op: z.enum(ALL_OPS),
  value: z.unknown().optional(),
});
// Three levels at most (a group, inside a group, inside the root): enough
// for "A and (B or C)" without letting a form become a program.
const level3 = z.object({ combinator, rules: z.array(ruleSchema).max(20) });
const level2 = z.object({ combinator, rules: z.array(z.union([ruleSchema, level3])).max(20) });
export const conditionsSchema = z.object({
  combinator,
  rules: z.array(z.union([ruleSchema, level2])).max(20),
});

export type Rule = z.infer<typeof ruleSchema>;
export type Conditions = { combinator: "and" | "or"; rules: (Rule | Conditions)[] };

export const EMPTY_CONDITIONS: Conditions = { combinator: "and", rules: [] };

export function isRule(r: Rule | Conditions): r is Rule {
  return "column" in r;
}

export class ConditionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConditionError";
  }
}

export function asList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (typeof value === "string") return value.split(",").map((s) => s.trim()).filter(Boolean);
  return value === undefined || value === null ? [] : [value];
}

export function asDays(value: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw new ConditionError(`Număr de zile invalid: ${String(value)}.`);
  return n;
}

export function asNumber(value: unknown): number {
  const n = Number(value);
  if (value === "" || value === null || !Number.isFinite(n)) {
    throw new ConditionError(`Număr invalid: ${String(value)}.`);
  }
  return n;
}

export function asDate(value: unknown): Date {
  const d = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(d.getTime())) throw new ConditionError(`Dată invalidă: ${String(value)}.`);
  return d;
}

// ---- evaluation on items (Filtru, Dacă) --------------------------------------

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

/** A dotted field path on an item ("cabinet.city"), own data properties only. */
export function fieldAt(item: unknown, path: string): unknown {
  let cur: unknown = item;
  for (const key of path.split(".")) {
    if (FORBIDDEN_KEYS.has(key)) return undefined;
    if (Array.isArray(cur) && /^\d+$/.test(key)) cur = cur[Number(key)];
    else if (cur && typeof cur === "object" && Object.hasOwn(cur, key)) cur = (cur as Record<string, unknown>)[key];
    else return undefined;
  }
  return cur;
}

function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || v === "" || (Array.isArray(v) && v.length === 0);
}

function same(a: unknown, b: unknown): boolean {
  const na = Number(a);
  const nb = Number(b);
  if (a !== "" && b !== "" && a !== null && b !== null && Number.isFinite(na) && Number.isFinite(nb)) {
    return na === nb;
  }
  return String(a ?? "") === String(b ?? "");
}

function dateOrNull(v: unknown): Date | null {
  if (isEmpty(v)) return null;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

function ruleMatches(rule: Rule, item: unknown, now: Date): boolean {
  const field = fieldAt(item, rule.column);
  const v = rule.value;
  const num = () => Number(field);
  const day = 86_400_000;
  switch (rule.op) {
    case "eq":
      return same(field, v);
    case "neq":
      return !same(field, v);
    case "contains":
      return String(field ?? "").toLowerCase().includes(String(v ?? "").toLowerCase());
    case "starts_with":
      return String(field ?? "").toLowerCase().startsWith(String(v ?? "").toLowerCase());
    case "in":
      return asList(v).some((x) => same(field, x));
    case "not_in":
      return !asList(v).some((x) => same(field, x));
    case "empty":
      return isEmpty(field);
    case "not_empty":
      return !isEmpty(field);
    case "gt":
      return !isEmpty(field) && num() > asNumber(v);
    case "gte":
      return !isEmpty(field) && num() >= asNumber(v);
    case "lt":
      return !isEmpty(field) && num() < asNumber(v);
    case "lte":
      return !isEmpty(field) && num() <= asNumber(v);
    case "before": {
      const d = dateOrNull(field);
      return !!d && d < asDate(v);
    }
    case "after": {
      const d = dateOrNull(field);
      return !!d && d > asDate(v);
    }
    case "within_last_days": {
      const d = dateOrNull(field);
      return !!d && d.getTime() >= now.getTime() - asDays(v) * day;
    }
    case "older_than_days": {
      const d = dateOrNull(field);
      return !!d && d.getTime() < now.getTime() - asDays(v) * day;
    }
    case "is_true":
      return field === true || field === "true";
    case "is_false":
      return field === false || field === "false";
  }
}

/** Does an item satisfy the conditions? No rules = yes. */
export function matchesConditions(conditions: Conditions, item: unknown, now: Date): boolean {
  if (conditions.rules.length === 0) return true;
  const results = conditions.rules.map((r) =>
    isRule(r) ? ruleMatches(r, item, now) : matchesConditions(r, item, now),
  );
  return conditions.combinator === "and" ? results.every(Boolean) : results.some(Boolean);
}
