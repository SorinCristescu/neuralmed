import type { Item } from "@/features/workflows/types";

// Expressions in workflow node settings (docs/plans/automatizari.md, step 4).
//
//   "Bună ziua, {{ $json.name }}"            → text with values filled in
//   "{{ $json.tags }}"                       → the raw value (array, number…)
//   '{{ $node["Caută clienți"].json.total }}' → another node's first item
//   '{{ date(addDays($now, 3), "dd.MM.yyyy") }}'
//
// A tiny tokenizer + parser over a closed grammar: data paths, literals and a
// whitelist of functions. There is no eval, no Function, no operators and no
// method calls, so a workflow setting can only ever READ the data it is given.

export type ExprScope = {
  /** The item the node is processing. */
  json: Item;
  /** The data the run was started with. */
  trigger: Item;
  /** Earlier nodes by name: their first item and all their items. */
  nodes: Record<string, { json: Item; items: Item[] }>;
  run: { id: string; workflowId: string };
  now: Date;
};

export class ExpressionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExpressionError";
  }
}

const TZ = "Europe/Bucharest";
const FORBIDDEN = new Set(["__proto__", "constructor", "prototype"]);

// ---- tokens ---------------------------------------------------------------

type Tok =
  | { t: "root"; v: string } // $json, $node, …
  | { t: "id"; v: string }
  | { t: "str"; v: string }
  | { t: "num"; v: number }
  | { t: "p"; v: "." | "[" | "]" | "(" | ")" | "," };

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (c === "$" || /[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      const word = src.slice(i, j);
      out.push(c === "$" ? { t: "root", v: word } : { t: "id", v: word });
      i = j;
    } else if (/[0-9]/.test(c) || (c === "-" && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i + 1;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      const n = Number(src.slice(i, j));
      if (Number.isNaN(n)) throw new ExpressionError(`Număr invalid: ${src.slice(i, j)}.`);
      out.push({ t: "num", v: n });
      i = j;
    } else if (c === '"' || c === "'") {
      let j = i + 1;
      let s = "";
      while (j < src.length && src[j] !== c) {
        if (src[j] === "\\" && j + 1 < src.length) j++;
        s += src[j];
        j++;
      }
      if (j >= src.length) throw new ExpressionError("Text neînchis în expresie.");
      out.push({ t: "str", v: s });
      i = j + 1;
    } else if (".[](),".includes(c)) {
      out.push({ t: "p", v: c as "." });
      i++;
    } else {
      throw new ExpressionError(`Caracter nepermis în expresie: „${c}”.`);
    }
  }
  return out;
}

// ---- parse + evaluate -------------------------------------------------------

type Fn = (...args: unknown[]) => unknown;

const FUNCS: Record<string, Fn> = {
  upper: (v) => text(v).toUpperCase(),
  lower: (v) => text(v).toLowerCase(),
  trim: (v) => text(v).trim(),
  default: (v, fallback) => (v === undefined || v === null || v === "" ? fallback : v),
  join: (v, sep = ", ") => (Array.isArray(v) ? v.map(text).join(text(sep)) : text(v)),
  length: (v) => (Array.isArray(v) || typeof v === "string" ? v.length : 0),
  date: (v, fmt = "dd.MM.yyyy") => formatDate(toDate(v), text(fmt)),
  addDays: (v, n) => new Date(toDate(v).getTime() + Number(n) * 86_400_000).toISOString(),
};

class Parser {
  private i = 0;
  constructor(
    private readonly toks: Tok[],
    private readonly scope: ExprScope,
  ) {}

  run(): unknown {
    if (this.toks.length === 0) throw new ExpressionError("Expresie goală.");
    const v = this.value();
    if (this.i < this.toks.length) throw new ExpressionError("Expresia are elemente în plus.");
    return v;
  }

  private peek(): Tok | undefined {
    return this.toks[this.i];
  }

  private take(): Tok {
    const t = this.toks[this.i++];
    if (!t) throw new ExpressionError("Expresia se termină prea devreme.");
    return t;
  }

  private expect(v: string): void {
    const t = this.take();
    if (t.t !== "p" || t.v !== v) throw new ExpressionError(`Lipsește „${v}” în expresie.`);
  }

  private value(): unknown {
    const t = this.take();
    if (t.t === "str" || t.t === "num") return t.v;
    if (t.t === "id") {
      if (t.v === "true") return true;
      if (t.v === "false") return false;
      if (t.v === "null") return null;
      const fn = Object.hasOwn(FUNCS, t.v) ? FUNCS[t.v] : undefined;
      if (!fn) throw new ExpressionError(`Funcție necunoscută: ${t.v}.`);
      this.expect("(");
      const args: unknown[] = [];
      if (!(this.peek()?.t === "p" && this.peek()?.v === ")")) {
        args.push(this.value());
        while (this.peek()?.t === "p" && this.peek()?.v === ",") {
          this.i++;
          args.push(this.value());
        }
      }
      this.expect(")");
      return fn(...args);
    }
    if (t.t === "root") return this.path(this.root(t.v));
    throw new ExpressionError("Expresie invalidă.");
  }

  private root(name: string): unknown {
    switch (name) {
      case "$json":
        return this.scope.json;
      case "$trigger":
        return this.scope.trigger;
      case "$run":
        return this.scope.run;
      case "$now":
        return this.scope.now.toISOString();
      case "$node": {
        this.expect("[");
        const key = this.take();
        if (key.t !== "str") throw new ExpressionError('Folosiți $node["Numele nodului"].');
        this.expect("]");
        const node = Object.hasOwn(this.scope.nodes, key.v) ? this.scope.nodes[key.v] : undefined;
        if (!node) throw new ExpressionError(`Nodul „${key.v}” nu există sau nu a rulat încă.`);
        return node;
      }
      default:
        throw new ExpressionError(`Necunoscut: ${name}.`);
    }
  }

  private path(start: unknown): unknown {
    let cur = start;
    for (;;) {
      const t = this.peek();
      if (t?.t === "p" && t.v === ".") {
        this.i++;
        const key = this.take();
        if (key.t !== "id") throw new ExpressionError("După „.” urmează numele unui câmp.");
        cur = get(cur, key.v);
      } else if (t?.t === "p" && t.v === "[") {
        this.i++;
        const key = this.take();
        if (key.t !== "str" && key.t !== "num") throw new ExpressionError("Între [ ] se pune un text sau un număr.");
        this.expect("]");
        cur = get(cur, key.v);
      } else {
        return cur;
      }
    }
  }
}

/** Own data properties only: no prototype walk, no methods. */
function get(obj: unknown, key: string | number): unknown {
  if (typeof key === "string" && FORBIDDEN.has(key)) {
    throw new ExpressionError(`Câmp nepermis: ${key}.`);
  }
  if (Array.isArray(obj)) {
    const idx = typeof key === "number" ? key : /^\d+$/.test(key) ? Number(key) : NaN;
    return Number.isInteger(idx) ? obj[idx] : undefined;
  }
  if (obj && typeof obj === "object" && Object.hasOwn(obj, String(key))) {
    return (obj as Record<string, unknown>)[String(key)];
  }
  return undefined;
}

// ---- helpers ------------------------------------------------------------------

function text(v: unknown): string {
  if (v === undefined || v === null) return "";
  if (typeof v === "object") return JSON.stringify(v);
  return String(v);
}

function toDate(v: unknown): Date {
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) throw new ExpressionError(`Dată invalidă: ${text(v)}.`);
  return d;
}

function formatDate(d: Date, fmt: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return fmt
    .replace("yyyy", parts.year)
    .replace("MM", parts.month)
    .replace("dd", parts.day)
    .replace("HH", parts.hour)
    .replace("mm", parts.minute);
}

// ---- public API -----------------------------------------------------------------

const EXPR = /\{\{([\s\S]*?)\}\}/g;
const WHOLE = /^\{\{([\s\S]*?)\}\}$/;

export function evaluate(expression: string, scope: ExprScope): unknown {
  return new Parser(tokenize(expression), scope).run();
}

/** Fill every {{ … }} in a string. A string that is ONE expression keeps the raw value. */
export function renderTemplate(template: string, scope: ExprScope): unknown {
  if (!template.includes("{{")) return template;
  const whole = template.match(WHOLE);
  if (whole && !whole[1].includes("{{")) return evaluate(whole[1], scope);
  return template.replace(EXPR, (_, e: string) => text(evaluate(e, scope)));
}

/** Render every string inside a node's params, at any depth. */
export function resolveParams<T>(params: T, scope: ExprScope): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return renderTemplate(v, scope);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    }
    return v;
  };
  return walk(params) as T;
}
