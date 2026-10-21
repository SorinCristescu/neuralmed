"use client";

import * as React from "react";
import { FlaskConical, Trash2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import { NMSwitch } from "@/components/nm/switch";
import { EMPTY_CONDITIONS, type Conditions } from "@/features/workflows/conditions";
import type { ExpressionField, FlowNode } from "@/features/workflows/editor/flow";
import type { NodeResult, OnError } from "@/features/workflows/types";

import type { CatalogNode, CatalogSource } from "./catalog";
import { ConditionsField, CronField, KeyValueField, ListField, Select, TextField } from "./fields";
import { OutputView } from "./OutputView";
import { WebhookAddress } from "./WebhookAddress";

// Right-hand panel (step 10): the selected node's settings, generated from
// its field hints, and the items it produced in the last run.

const ON_ERROR: { value: OnError; label: string }[] = [
  { value: "stop", label: "Oprește rularea" },
  { value: "continue", label: "Continuă cu elementele primite" },
  { value: "error_port", label: "Trimite pe ieșirea „eroare”" },
];

const SIDE_EFFECT_NOTE: Record<string, string> = {
  external: "Trimite în afara platformei. Rulările de test doar simulează acest pas.",
  internal: "Modifică date NeuralMed. Rulările de test doar simulează acest pas.",
};

export function NodePanel({
  node,
  def,
  sources,
  workflowId,
  credentials = [],
  workflows = [],
  fields,
  takenNames,
  onChange,
  onDelete,
  onTest,
  testing,
  result,
}: {
  node: FlowNode;
  def: CatalogNode | undefined;
  sources: CatalogSource[];
  workflowId: string;
  /** Pickers for connections and sub-workflows (no secrets). */
  credentials?: { id: string; type: string; name: string }[];
  workflows?: { id: string; name: string }[];
  fields: ExpressionField[];
  takenNames: string[];
  onChange: (data: Partial<FlowNode["data"]>) => void;
  onDelete: () => void;
  onTest: () => void;
  testing: boolean;
  result: { output: NodeResult | null; status?: string; error?: string | null } | null;
}) {
  const params = node.data.params;
  const setParam = (key: string, value: unknown) => onChange({ params: { ...params, [key]: value } });
  const source = sources.find((s) => s.key === params.source);
  // null = not editing: show the node's own name (it may change by undo).
  const [editing, setEditing] = React.useState<string | null>(null);
  const name = editing ?? node.data.name;
  const nameTaken = takenNames.some((n) => n.toLowerCase() === name.trim().toLowerCase());

  if (!def) {
    return (
      <div className="p-4 font-mono text-sm text-destructive">
        Tip de nod necunoscut: {node.data.type}. Ștergeți-l.
        <NMButton variant="danger" size="sm" className="mt-3" onClick={onDelete}>
          Șterge
        </NMButton>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto overscroll-contain p-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">{def.label}</p>
          <p className="mt-1 font-mono text-xs text-muted-foreground">{def.description}</p>
          {SIDE_EFFECT_NOTE[def.sideEffect] && (
            <p className="mt-2 border border-warning bg-warning-soft px-2 py-1 font-mono text-[11px]">
              {SIDE_EFFECT_NOTE[def.sideEffect]}
            </p>
          )}
        </div>

        <div className="grid gap-2">
          <NMLabel htmlFor="node-name">Numele pasului</NMLabel>
          <NMInput
            id="node-name"
            value={name}
            aria-invalid={nameTaken || !name.trim()}
            onChange={(e) => setEditing(e.target.value)}
            onBlur={() => {
              if (name.trim() && !nameTaken) onChange({ name: name.trim() });
              setEditing(null);
            }}
            className="py-2 text-xs"
          />
          {nameTaken && <p className="font-mono text-[11px] text-destructive">Alt pas are deja acest nume.</p>}
        </div>

        {def.fields.map((f) => {
          const id = `f-${f.key}`;
          const raw = params[f.key];
          const label = (
            <NMLabel htmlFor={id}>
              {f.label}
              {def.required.includes(f.key) && <span className="text-destructive"> *</span>}
            </NMLabel>
          );
          let control: React.ReactNode;
          switch (f.kind) {
            case "select":
            case "source": {
              const options =
                f.optionsFrom === "source-columns"
                  ? (source?.columns ?? []).map((c) => ({ value: c.key, label: c.label }))
                  : f.optionsFrom?.startsWith("credentials:")
                    ? credentials
                        .filter((c) => c.type === f.optionsFrom!.slice("credentials:".length))
                        .map((c) => ({ value: c.id, label: c.name }))
                    : f.optionsFrom === "workflows"
                      ? workflows.map((w) => ({ value: w.id, label: w.name }))
                      : (f.options ?? []);
              control = <Select id={id} value={typeof raw === "string" ? raw : undefined} onChange={(v) => setParam(f.key, v)} options={options} />;
              break;
            }
            case "boolean":
              control = <NMSwitch id={id} checked={raw === true} onCheckedChange={(v) => setParam(f.key, v)} />;
              break;
            case "conditions":
              control = (
                <ConditionsField
                  value={(raw as Conditions | undefined) ?? EMPTY_CONDITIONS}
                  onChange={(c) => setParam(f.key, c)}
                  source={def.type === "db.select" ? source : undefined}
                  fields={fields}
                />
              );
              break;
            case "keyvalue":
              control = (
                <KeyValueField
                  value={Array.isArray(raw) ? (raw as { name: string; value: unknown }[]) : []}
                  onChange={(v) => setParam(f.key, v)}
                  fields={fields}
                />
              );
              break;
            case "cron":
              control = (
                <CronField
                  id={id}
                  value={typeof raw === "string" ? raw : ""}
                  onChange={(v) => setParam(f.key, v)}
                  presets={f.options ?? []}
                />
              );
              break;
            case "webhook":
              control = <WebhookAddress workflowId={workflowId} nodeId={node.id} />;
              break;
            case "list":
              control = <ListField value={Array.isArray(raw) ? (raw as string[]) : []} onChange={(v) => setParam(f.key, v)} />;
              break;
            default:
              control = (
                <TextField
                  id={id}
                  type={f.kind === "number" ? "number" : "text"}
                  multiline={f.kind === "textarea"}
                  value={raw === undefined || raw === null ? "" : String(raw)}
                  placeholder={f.placeholder}
                  onChange={(v) => setParam(f.key, f.kind === "number" && v !== "" && !v.includes("{{") ? Number(v) : v)}
                  fields={f.expression ? fields : undefined}
                />
              );
          }
          return (
            <div key={f.key} className="grid gap-2">
              {label}
              {control}
              {f.help && <p className="font-mono text-[11px] text-muted-foreground">{f.help}</p>}
            </div>
          );
        })}

        {def.category !== "trigger" && (
          <div className="grid gap-2">
            <NMLabel>La eroare</NMLabel>
            <Select
              value={node.data.onError ?? "stop"}
              onChange={(v) => onChange({ onError: v === "stop" ? undefined : (v as OnError) })}
              options={ON_ERROR}
            />
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <NMButton type="button" variant="ghost" size="sm" onClick={onTest} disabled={testing}>
            <FlaskConical aria-hidden /> {testing ? "Se testează…" : "Testează nodul"}
          </NMButton>
          <NMButton type="button" variant="ghost" size="sm" onClick={onDelete}>
            <Trash2 aria-hidden /> Șterge
          </NMButton>
        </div>

        {result && <OutputView result={result} />}
      </div>
    </div>
  );
}
