"use client";

import "@xyflow/react/dist/style.css";

import * as React from "react";
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  type Edge,
  type Node,
  type NodeProps,
} from "@xyflow/react";

import { useTheme } from "@/components/theme-provider";
import { FLOW_EDGES, FLOW_NODES, type FlowNodeKind } from "@/features/reception/flow/receptionFlow";

// The conversation map, read-only. `path` = every node the lab call has
// visited (highlighted), `current` = the selected turn's nodes (strongest),
// `counts` = how many lines were said at each node. Clicking a node reports it.

const COL_W = 250;
const ROW_H = 100;

type Data = { label: string; kind: FlowNodeKind; state: "idle" | "path" | "current"; count: number };

const KIND_CLASS: Record<FlowNodeKind, string> = {
  step: "bg-surface-card border-border-muted",
  decision: "bg-background border-primary border-dashed",
  tool: "bg-primary-soft border-primary",
  say: "bg-background border-faint italic",
  end: "bg-success-soft border-success",
  code: "bg-warning-soft border-warning",
  danger: "bg-danger-soft border-destructive",
  wait: "bg-warning-soft border-warning border-dashed",
};

function FlowCard({ data }: NodeProps<Node<Data>>) {
  const ring =
    data.state === "current"
      ? "ring-2 ring-primary ring-offset-2 ring-offset-background"
      : data.state === "path"
        ? "ring-1 ring-primary"
        : "opacity-80";
  return (
    <div
      className={`relative w-[210px] border px-3 py-2 text-center font-sans text-[11px] leading-snug whitespace-pre-line text-foreground ${KIND_CLASS[data.kind]} ${ring}`}
    >
      <Handle type="target" position={Position.Top} className="!size-2 !rounded-none !border !bg-background" />
      {data.label}
      {data.count > 0 && (
        <span className="absolute -top-2 -right-2 border border-primary bg-primary px-1 font-mono text-[10px] text-white">
          {data.count}
        </span>
      )}
      <Handle type="source" position={Position.Bottom} className="!size-2 !rounded-none !border !bg-background" />
    </div>
  );
}

const NODE_TYPES = { card: FlowCard };

export type FlowViewProps = {
  path?: string[];
  current?: string[];
  counts?: Record<string, number>;
  onNodeClick?: (id: string) => void;
};

function FlowCanvas({ path = [], current = [], counts = {}, onNodeClick }: FlowViewProps) {
  const { theme } = useTheme();
  const visited = React.useMemo(() => new Set(path), [path]);
  const now = React.useMemo(() => new Set(current), [current]);

  const nodes: Node<Data>[] = React.useMemo(
    () =>
      FLOW_NODES.map((f) => ({
        id: f.id,
        type: "card",
        position: { x: f.col * COL_W, y: f.row * ROW_H },
        data: {
          label: f.label,
          kind: f.kind,
          state: now.has(f.id) ? "current" : visited.has(f.id) ? "path" : "idle",
          count: counts[f.id] ?? 0,
        },
      })),
    [visited, now, counts],
  );

  // An edge is "walked" when the call went from one end to the other.
  const walked = React.useMemo(() => {
    const pairs = new Set<string>();
    for (let i = 1; i < path.length; i++) pairs.add(`${path[i - 1]}>${path[i]}`);
    return pairs;
  }, [path]);

  const edges: Edge[] = React.useMemo(
    () =>
      FLOW_EDGES.map((e) => {
        const on = walked.has(`${e.from}>${e.to}`) || (visited.has(e.from) && visited.has(e.to));
        return {
          id: `${e.from}-${e.to}`,
          source: e.from,
          target: e.to,
          label: e.label,
          type: "smoothstep",
          animated: walked.has(`${e.from}>${e.to}`),
          style: {
            strokeWidth: on ? 2 : 1.2,
            stroke: on ? "var(--color-primary)" : "var(--color-faint)",
            strokeDasharray: e.back ? "5 4" : undefined,
          },
          labelStyle: { fontSize: 10, fontFamily: "var(--font-mono)" },
        };
      }),
    [walked, visited],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={NODE_TYPES}
      colorMode={theme === "dark" ? "dark" : "light"}
      nodesDraggable={false}
      nodesConnectable={false}
      elementsSelectable={false}
      onNodeClick={(_, node) => onNodeClick?.(node.id)}
      fitView
      fitViewOptions={{ padding: 0.1 }}
      minZoom={0.2}
      proOptions={{ hideAttribution: true }}
    >
      <Background gap={24} />
      <Controls showInteractive={false} />
    </ReactFlow>
  );
}

export function ReceptionFlowView(props: FlowViewProps) {
  return (
    <ReactFlowProvider>
      <FlowCanvas {...props} />
    </ReactFlowProvider>
  );
}
