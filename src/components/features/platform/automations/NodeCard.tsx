"use client";

import * as React from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import {
  Bot,
  Database,
  GitBranch,
  Play,
  Send,
  type LucideIcon,
} from "lucide-react";

import type { FlowNode } from "@/features/workflows/editor/flow";
import { cn } from "@/lib/utils";

import { portsOf, STATUS_LABEL, type CatalogNode } from "./catalog";

const ICON: Record<string, LucideIcon> = {
  trigger: Play,
  data: Database,
  logic: GitBranch,
  ai: Bot,
  send: Send,
};

// The definitions reach the card through context: React Flow passes only
// node data, and the catalog is the same for every node.
export const CatalogContext = React.createContext<Map<string, CatalogNode>>(new Map());

export function NodeCard({ data, selected }: NodeProps<FlowNode>) {
  const defs = React.useContext(CatalogContext);
  const def = defs.get(data.type);
  const Icon = ICON[def?.category ?? "logic"] ?? GitBranch;
  const outputs = def ? portsOf(def, data.params, data.onError) : [];
  const inputs = def?.inputs ?? [];
  const run = data.run;
  const rows = Math.max(outputs.length, inputs.length, 1);

  return (
    <div
      className={cn(
        "relative w-56 border bg-card font-mono text-foreground",
        selected ? "border-primary outline outline-1 outline-primary" : "border-border",
        !def && "border-destructive",
      )}
      style={{ minHeight: 56 + Math.max(0, rows - 1) * 22 }}
    >
      <div className="flex items-start gap-2 p-3">
        <span
          className={cn(
            "flex size-7 shrink-0 items-center justify-center",
            def?.category === "trigger" ? "bg-primary text-white" : "bg-surface-card text-foreground",
          )}
        >
          <Icon className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{data.name}</p>
          <p className="truncate text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
            {def?.label ?? `Necunoscut: ${data.type}`}
          </p>
        </div>
      </div>

      {run && (
        <div
          className={cn(
            "absolute -top-3 right-2 border px-1.5 py-0.5 text-[10px] uppercase tracking-[0.04em]",
            run.status === "succeeded" && "border-success bg-success-soft",
            run.status === "failed" && "border-destructive bg-danger-soft",
            run.status === "skipped" && "border-border-muted bg-surface-card text-muted-foreground",
          )}
          title={run.error ?? undefined}
        >
          {STATUS_LABEL[run.status] ?? run.status}
          {run.status !== "skipped" && ` · ${run.itemCount}`}
        </div>
      )}

      {inputs.map((port, i) => (
        <Handle
          key={port}
          id={port}
          type="target"
          position={Position.Left}
          className="!size-3 !rounded-none !border !border-border !bg-card"
          style={{ top: 28 + i * 22 }}
        >
          {inputs.length > 1 && (
            <span className="pointer-events-none absolute left-3 -top-1 text-[10px] uppercase text-muted-foreground">
              {port}
            </span>
          )}
        </Handle>
      ))}

      {outputs.map((port, i) => (
        <Handle
          key={port.id}
          id={port.id}
          type="source"
          position={Position.Right}
          className={cn(
            "!size-3 !rounded-none !border !border-border",
            port.id === "error" ? "!bg-destructive" : "!bg-primary",
          )}
          style={{ top: 28 + i * 22 }}
        >
          {outputs.length > 1 && (
            <span className="pointer-events-none absolute right-3 -top-1 whitespace-nowrap text-[10px] uppercase text-muted-foreground">
              {port.label}
            </span>
          )}
        </Handle>
      ))}
    </div>
  );
}
