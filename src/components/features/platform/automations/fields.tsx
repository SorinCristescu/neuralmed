"use client";

import * as React from "react";
import { Braces, Plus, Trash2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMInput, NMTextarea } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  ALL_OPS,
  OP_LABEL,
  OPS_BY_TYPE,
  UNARY,
  isRule,
  type ColumnType,
  type Conditions,
  type Op,
  type Rule,
} from "@/features/workflows/conditions";
import type { ExpressionField } from "@/features/workflows/editor/flow";

import type { CatalogSource } from "./catalog";

// Form controls for node settings (step 10). Every text control can take a
// {{ expression }}; the picker lists the fields the last test run produced.

export function Select({
  value,
  onChange,
  options,
  placeholder = "Alegeți",
  id,
}: {
  value: string | undefined;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder?: string;
  id?: string;
}) {
  return (
    <NMSelect value={value || undefined} onValueChange={onChange}>
      <NMSelectTrigger id={id} className="w-full">
        <NMSelectValue placeholder={placeholder} />
      </NMSelectTrigger>
      <NMSelectContent>
        {options.map((o) => (
          <NMSelectItem key={o.value} value={o.value}>
            {o.label}
          </NMSelectItem>
        ))}
      </NMSelectContent>
    </NMSelect>
  );
}

export function ExpressionPicker({
  fields,
  onPick,
}: {
  fields: ExpressionField[];
  onPick: (expression: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Inserează un câmp"
          title="Inserează un câmp din pașii anteriori"
          className="flex size-8 shrink-0 items-center justify-center border border-border bg-card text-muted-foreground hover:bg-primary hover:text-white"
        >
          <Braces className="size-4" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-72 w-72 overflow-y-auto rounded-none p-0 font-mono">
        {fields.length === 0 ? (
          <p className="p-3 text-xs text-muted-foreground">
            Rulați un test ca să vedeți câmpurile pașilor anteriori. Puteți scrie și direct, de ex.{" "}
            <code>{"{{ $json.email }}"}</code>.
          </p>
        ) : (
          <ul>
            {fields.map((f) => (
              <li key={f.expression}>
                <button
                  type="button"
                  className="flex w-full items-baseline justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-surface-card"
                  onClick={() => {
                    onPick(f.expression);
                    setOpen(false);
                  }}
                >
                  <span className="truncate">{f.label}</span>
                  <span className="shrink-0 text-[10px] uppercase text-muted-foreground">{f.node}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  );
}

export function TextField({
  id,
  value,
  onChange,
  multiline,
  placeholder,
  fields,
  type = "text",
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  fields?: ExpressionField[];
  type?: "text" | "number";
}) {
  const insert = (expr: string) => onChange(value ? `${value}${value.endsWith(" ") ? "" : " "}${expr}` : expr);
  return (
    <div className="flex items-start gap-2">
      {multiline ? (
        <NMTextarea id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="min-h-28 text-xs" />
      ) : (
        <NMInput
          id={id}
          type={type}
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className="py-2 text-xs"
        />
      )}
      {fields && <ExpressionPicker fields={fields} onPick={insert} />}
    </div>
  );
}

// ---- conditions -------------------------------------------------------------

const ROW_OPS = ALL_OPS.map((o) => ({ value: o, label: OP_LABEL[o] }));

function RuleRow({
  rule,
  onChange,
  onRemove,
  source,
  fields,
}: {
  rule: Rule;
  onChange: (r: Rule) => void;
  onRemove: () => void;
  source?: CatalogSource;
  fields: ExpressionField[];
}) {
  const column = source?.columns.find((c) => c.key === rule.column);
  const ops = column ? (OPS_BY_TYPE[column.type as ColumnType] as readonly Op[]).map((o) => ({ value: o, label: OP_LABEL[o] })) : ROW_OPS;
  const value = rule.value === undefined || rule.value === null ? "" : String(rule.value);

  return (
    <div className="grid gap-2 border border-border-muted p-2">
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          {source ? (
            <Select
              value={rule.column}
              onChange={(c) => {
                const col = source.columns.find((x) => x.key === c);
                const allowed = col ? (OPS_BY_TYPE[col.type as ColumnType] as readonly Op[]) : ALL_OPS;
                onChange({ ...rule, column: c, op: allowed.includes(rule.op) ? rule.op : allowed[0] });
              }}
              options={source.columns.map((c) => ({ value: c.key, label: c.label }))}
              placeholder="Coloană"
            />
          ) : (
            <NMInput
              value={rule.column}
              placeholder="câmp (ex. status)"
              onChange={(e) => onChange({ ...rule, column: e.target.value })}
              className="py-2 text-xs"
            />
          )}
        </div>
        <button type="button" aria-label="Șterge condiția" onClick={onRemove} className="text-muted-foreground hover:text-destructive">
          <Trash2 className="size-4" />
        </button>
      </div>
      <Select value={rule.op} onChange={(op) => onChange({ ...rule, op: op as Op })} options={ops} placeholder="Operator" />
      {!UNARY.has(rule.op) &&
        (column?.options.length && ["eq", "neq"].includes(rule.op) ? (
          <Select value={value} onChange={(v) => onChange({ ...rule, value: v })} options={column.options} placeholder="Valoare" />
        ) : (
          <TextField
            id={`v-${rule.column}`}
            value={value}
            placeholder={["in", "not_in"].includes(rule.op) ? "valori separate prin virgulă" : "valoare sau {{ expresie }}"}
            onChange={(v) => onChange({ ...rule, value: v })}
            fields={fields}
          />
        ))}
    </div>
  );
}

export function ConditionsField({
  value,
  onChange,
  source,
  fields,
  depth = 0,
}: {
  value: Conditions;
  onChange: (c: Conditions) => void;
  source?: CatalogSource;
  fields: ExpressionField[];
  depth?: number;
}) {
  const set = (i: number, r: Rule | Conditions) => onChange({ ...value, rules: value.rules.map((x, j) => (j === i ? r : x)) });
  const remove = (i: number) => onChange({ ...value, rules: value.rules.filter((_, j) => j !== i) });
  const firstColumn = source?.columns[0]?.key ?? "";

  return (
    <div className="grid gap-2">
      {value.rules.length > 1 && (
        <Select
          value={value.combinator}
          onChange={(c) => onChange({ ...value, combinator: c as "and" | "or" })}
          options={[
            { value: "and", label: "Toate condițiile (ȘI)" },
            { value: "or", label: "Oricare condiție (SAU)" },
          ]}
        />
      )}
      {value.rules.map((r, i) =>
        isRule(r) ? (
          <RuleRow key={i} rule={r} onChange={(x) => set(i, x)} onRemove={() => remove(i)} source={source} fields={fields} />
        ) : (
          <div key={i} className="grid gap-2 border-l-2 border-primary pl-2">
            <ConditionsField value={r} onChange={(x) => set(i, x)} source={source} fields={fields} depth={depth + 1} />
            <button type="button" onClick={() => remove(i)} className="w-fit font-mono text-[11px] uppercase text-muted-foreground hover:text-destructive">
              Șterge grupul
            </button>
          </div>
        ),
      )}
      <div className="flex flex-wrap gap-2">
        <NMButton
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onChange({ ...value, rules: [...value.rules, { column: firstColumn, op: "eq", value: "" }] })}
        >
          <Plus aria-hidden /> Condiție
        </NMButton>
        {depth < 2 && (
          <NMButton
            type="button"
            variant="ghost"
            size="sm"
            onClick={() =>
              onChange({
                ...value,
                rules: [...value.rules, { combinator: "or", rules: [{ column: firstColumn, op: "eq", value: "" }] }],
              })
            }
          >
            <Plus aria-hidden /> Grup
          </NMButton>
        )}
      </div>
    </div>
  );
}

// ---- lists ------------------------------------------------------------------

export function KeyValueField({
  value,
  onChange,
  fields,
}: {
  value: { name: string; value: unknown }[];
  onChange: (v: { name: string; value: unknown }[]) => void;
  fields: ExpressionField[];
}) {
  return (
    <div className="grid gap-2">
      {value.map((row, i) => (
        <div key={i} className="grid gap-2 border border-border-muted p-2">
          <div className="flex items-center gap-2">
            <NMInput
              value={row.name}
              placeholder="nume câmp"
              onChange={(e) => onChange(value.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))}
              className="py-2 text-xs"
            />
            <button
              type="button"
              aria-label="Șterge câmpul"
              onClick={() => onChange(value.filter((_, j) => j !== i))}
              className="text-muted-foreground hover:text-destructive"
            >
              <Trash2 className="size-4" />
            </button>
          </div>
          <TextField
            id={`kv-${i}`}
            value={row.value === undefined || row.value === null ? "" : String(row.value)}
            placeholder="valoare sau {{ expresie }}"
            onChange={(v) => onChange(value.map((r, j) => (j === i ? { ...r, value: v } : r)))}
            fields={fields}
          />
        </div>
      ))}
      <NMButton type="button" variant="ghost" size="sm" className="w-fit" onClick={() => onChange([...value, { name: "", value: "" }])}>
        <Plus aria-hidden /> Câmp
      </NMButton>
    </div>
  );
}

export function ListField({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="grid gap-2">
      {value.map((v, i) => (
        <div key={i} className="flex items-center gap-2">
          <NMInput
            value={v}
            onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))}
            className="py-2 text-xs"
          />
          <button
            type="button"
            aria-label="Șterge"
            onClick={() => onChange(value.filter((_, j) => j !== i))}
            className="text-muted-foreground hover:text-destructive"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      ))}
      <NMButton type="button" variant="ghost" size="sm" className="w-fit" onClick={() => onChange([...value, ""])}>
        <Plus aria-hidden /> Adaugă
      </NMButton>
    </div>
  );
}

// ---- schedule -----------------------------------------------------------------

export function CronField({
  id,
  value,
  onChange,
  presets,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  presets: { value: string; label: string }[];
}) {
  const [preview, setPreview] = React.useState<{ error: string | null; next: Date[] }>({ error: null, next: [] });
  // cron-parser only loads with the editor, on demand.
  React.useEffect(() => {
    let live = true;
    void import("@/features/workflows/schedule").then(({ validateCron, nextRuns }) => {
      if (!live) return;
      if (!value.trim()) return setPreview({ error: null, next: [] });
      const error = validateCron(value);
      setPreview({ error, next: error ? [] : nextRuns(value, new Date(), 3) });
    });
    return () => {
      live = false;
    };
  }, [value]);
  const preset = presets.some((p) => p.value === value.trim()) ? value.trim() : "custom";

  return (
    <div className="grid gap-2">
      <Select
        id={id}
        value={preset}
        onChange={(v) => v !== "custom" && onChange(v)}
        options={[...presets, { value: "custom", label: "Expresie cron proprie" }]}
      />
      <NMInput
        aria-label="Expresie cron"
        value={value}
        placeholder="0 9 * * 1-5"
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={!!preview.error}
        className="py-2 text-xs"
      />
      {preview.error ? (
        <p className="font-mono text-[11px] text-destructive">{preview.error}</p>
      ) : preview.next.length ? (
        <p className="font-mono text-[11px] text-muted-foreground">
          Următoarele rulări:{" "}
          {preview.next
            .map((d) => d.toLocaleString("ro-RO", { timeZone: "Europe/Bucharest", dateStyle: "short", timeStyle: "short" }))
            .join(" · ")}
        </p>
      ) : null}
    </div>
  );
}
