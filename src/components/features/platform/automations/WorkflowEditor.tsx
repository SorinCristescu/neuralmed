"use client";

import "@xyflow/react/dist/style.css";

import * as React from "react";
import Link from "next/link";
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChange,
  type NodeChange,
} from "@xyflow/react";
import { ArrowLeft, History, LayoutGrid, Pause, Play, Rocket, Undo2, Redo2 } from "lucide-react";

import { NMButton } from "@/components/nm/button";
import { useTheme } from "@/components/theme-provider";
import { NMInput } from "@/components/nm/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  autoLayout,
  expressionFields,
  fromFlow,
  pasteNodes,
  toFlow,
  uniqueName,
  type Clipboard,
  type FlowNode,
  type StepView,
} from "@/features/workflows/editor/flow";
import type { GraphIssue } from "@/features/workflows/graph";
import {
  getRunDetail,
  getVersions,
  getWorkflowDetail,
  publishWorkflowAction,
  renameWorkflowAction,
  restoreVersionAction,
  runWorkflowNow,
  saveDraftAction,
  setWorkflowStatusAction,
  testNodeAction,
} from "@/features/workflows/server/workflowActions";
import type { Item, NodeResult, WorkflowGraph } from "@/features/workflows/types";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

import { STATUS_LABEL, portsOf, type Catalog } from "./catalog";
import { CatalogContext, NodeCard } from "./NodeCard";
import { NodePanel } from "./NodePanel";
import { PulseIcon, WorkflowStatusBadge } from "./StatusVisuals";

// The Automatizări canvas (docs/plans/automatizari.md, step 10): drag nodes
// from the palette, wire ports, edit settings on the right, test-run and
// publish. The draft autosaves; history (undo/redo) records settled states.

const NODE_TYPES = { wf: NodeCard };
const DRAG_TYPE = "application/x-neuralmed-node";
const TERMINAL = new Set(["succeeded", "failed", "cancelled"]);

type Workflow = {
  id: string;
  name: string;
  status: string;
  activeVersionId: string | null;
  draftGraph: WorkflowGraph;
};

type RunState = {
  runId: string;
  status: string;
  error: string | null;
  steps: Record<string, StepView & { output: NodeResult | null }>;
};

const newId = () => `n_${crypto.randomUUID().slice(0, 8)}`;
const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

export function WorkflowEditor(props: { workflow: Workflow; catalog: Catalog }) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  );
}

function Editor({ workflow, catalog }: { workflow: Workflow; catalog: Catalog }) {
  const { theme } = useTheme();
  const flow = useReactFlow();
  const defs = React.useMemo(() => new Map(catalog.nodes.map((n) => [n.type, n])), [catalog]);
  const initial = React.useMemo(() => toFlow(workflow.draftGraph), [workflow.draftGraph]);

  const [nodes, setNodes] = React.useState<FlowNode[]>(initial.nodes);
  const [edges, setEdges] = React.useState<Edge[]>(initial.edges);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const [name, setName] = React.useState(workflow.name);
  const [status, setStatus] = React.useState(workflow.status);
  const [published, setPublished] = React.useState(!!workflow.activeVersionId);
  const [issues, setIssues] = React.useState<GraphIssue[]>([]);
  const [saveState, setSaveState] = React.useState<"saved" | "saving" | "dirty">("saved");
  const [run, setRun] = React.useState<RunState | null>(null);
  const [nodeTests, setNodeTests] = React.useState<Record<string, { output: NodeResult | null; error: string | null }>>({});
  const [testingNode, setTestingNode] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<null | "run" | "publish">(null);

  const graph = React.useMemo(() => fromFlow(nodes, edges), [nodes, edges]);
  const graphKey = React.useMemo(() => JSON.stringify(graph), [graph]);

  // ---- autosave --------------------------------------------------------------
  const savedKey = React.useRef(JSON.stringify(workflow.draftGraph));
  const saving = React.useRef<Promise<void> | null>(null);
  const save = React.useCallback(async (g: WorkflowGraph, key: string) => {
    if (key === savedKey.current) return;
    setSaveState("saving");
    const res = await saveDraftAction(workflow.id, g);
    if (res.ok) {
      savedKey.current = key;
      setIssues(res.issues);
      setSaveState("saved");
    } else {
      setSaveState("dirty");
      notify.error(res.message);
    }
  }, [workflow.id]);

  React.useEffect(() => {
    if (graphKey === savedKey.current) return;
    setSaveState("dirty");
    const t = setTimeout(() => {
      saving.current = save(graph, graphKey);
    }, 1200);
    return () => clearTimeout(t);
  }, [graph, graphKey, save]);

  /** Save now (before a run, a node test or a publish). */
  const flush = React.useCallback(async () => {
    await saving.current;
    await save(graph, graphKey);
  }, [graph, graphKey, save]);

  // ---- undo / redo: settled states only ----------------------------------------
  const past = React.useRef<WorkflowGraph[]>([]);
  const future = React.useRef<WorkflowGraph[]>([]);
  const stable = React.useRef<{ key: string; graph: WorkflowGraph }>({ key: graphKey, graph });
  const restoring = React.useRef(false);
  // Mirrors the stacks' sizes for the buttons (refs are not read in render).
  const [historySize, setHistorySize] = React.useState({ past: 0, future: 0 });
  const bump = () => setHistorySize({ past: past.current.length, future: future.current.length });

  React.useEffect(() => {
    if (restoring.current) {
      restoring.current = false;
      stable.current = { key: graphKey, graph };
      return;
    }
    const t = setTimeout(() => {
      if (graphKey === stable.current.key) return;
      past.current = [...past.current.slice(-49), stable.current.graph];
      future.current = [];
      stable.current = { key: graphKey, graph };
      bump();
    }, 600);
    return () => clearTimeout(t);
  }, [graph, graphKey]);

  const load = React.useCallback((g: WorkflowGraph) => {
    restoring.current = true;
    const next = toFlow(g);
    setNodes((prev) => next.nodes.map((n) => ({ ...n, data: { ...n.data, run: prev.find((p) => p.id === n.id)?.data.run } })));
    setEdges(next.edges);
  }, []);

  const undo = React.useCallback(() => {
    const prev = past.current.pop();
    if (!prev) return;
    future.current.push(stable.current.graph);
    load(prev);
    bump();
  }, [load]);

  const redo = React.useCallback(() => {
    const next = future.current.pop();
    if (!next) return;
    past.current.push(stable.current.graph);
    load(next);
    bump();
  }, [load]);

  // ---- nodes -----------------------------------------------------------------
  const onNodesChange = React.useCallback(
    (changes: NodeChange<FlowNode>[]) => setNodes((ns) => applyNodeChanges(changes, ns)),
    [],
  );
  const onEdgesChange = React.useCallback(
    (changes: EdgeChange[]) => setEdges((es) => applyEdgeChanges(changes, es)),
    [],
  );

  const isValidConnection = React.useCallback(
    (c: Connection | Edge) => {
      if (c.source === c.target) return false;
      const target = nodes.find((n) => n.id === c.target);
      if (!target || defs.get(target.data.type)?.category === "trigger") return false;
      return !edges.some(
        (e) => e.source === c.source && e.target === c.target && e.sourceHandle === c.sourceHandle && e.targetHandle === c.targetHandle,
      );
    },
    [nodes, edges, defs],
  );

  const onConnect = React.useCallback(
    (c: Connection) =>
      setEdges((es) =>
        addEdge({ ...c, id: `${c.source}:${c.sourceHandle}->${c.target}:${c.targetHandle}` }, es),
      ),
    [],
  );

  const addNode = React.useCallback(
    (type: string, position?: { x: number; y: number }) => {
      const def = defs.get(type);
      if (!def) return;
      if (def.category === "trigger" && nodes.some((n) => defs.get(n.data.type)?.category === "trigger")) {
        notify.warning("Un workflow are un singur declanșator. Ștergeți-l pe cel existent întâi.");
        return;
      }
      const id = newId();
      const where = position ?? flow.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 });
      setNodes((ns) => [
        ...ns.map((n) => ({ ...n, selected: false })),
        {
          id,
          type: "wf",
          position: where,
          selected: true,
          data: { type, name: uniqueName(def.label, ns.map((n) => n.data.name)), params: {} },
        },
      ]);
      setSelectedId(id);
    },
    [defs, nodes, flow],
  );

  const updateNode = React.useCallback((id: string, data: Partial<FlowNode["data"]>) => {
    setNodes((ns) => ns.map((n) => (n.id === id ? { ...n, data: { ...n.data, ...data } } : n)));
    // Ports may have changed (Comutator cases, "La eroare"): drop edges whose port is gone.
    if (data.params || "onError" in data) {
      setEdges((es) => {
        const node = nodes.find((n) => n.id === id);
        const def = node && defs.get(node.data.type);
        if (!node || !def) return es;
        const ports = portsOf(def, data.params ?? node.data.params, "onError" in data ? data.onError : node.data.onError).map((p) => p.id);
        return es.filter((e) => e.source !== id || ports.includes(e.sourceHandle ?? "main"));
      });
    }
  }, [nodes, defs]);

  const deleteNode = React.useCallback((id: string) => {
    setNodes((ns) => ns.filter((n) => n.id !== id));
    setEdges((es) => es.filter((e) => e.source !== id && e.target !== id));
    setSelectedId(null);
  }, []);

  // ---- keyboard: undo/redo, copy/paste ----------------------------------------
  const clipboard = React.useRef<Clipboard | null>(null);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || !(e.metaKey || e.ctrlKey)) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
      } else if ((k === "z" && e.shiftKey) || k === "y") {
        e.preventDefault();
        redo();
      } else if (k === "c") {
        const picked = new Set(nodes.filter((n) => n.selected).map((n) => n.id));
        if (!picked.size) return;
        const g = fromFlow(nodes, edges);
        clipboard.current = {
          nodes: g.nodes.filter((n) => picked.has(n.id) && defs.get(n.type)?.category !== "trigger"),
          edges: g.edges.filter((ed) => picked.has(ed.from) && picked.has(ed.to)),
        };
      } else if (k === "v" && clipboard.current?.nodes.length) {
        e.preventDefault();
        const pasted = pasteNodes(clipboard.current, nodes.map((n) => n.data.name), newId);
        const view = toFlow({ nodes: pasted.nodes, edges: pasted.edges });
        setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), ...view.nodes.map((n) => ({ ...n, selected: true }))]);
        setEdges((es) => [...es, ...view.edges]);
        clipboard.current = { nodes: pasted.nodes, edges: pasted.edges };
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nodes, edges, defs, undo, redo]);

  // ---- runs ---------------------------------------------------------------------
  const applyRun = React.useCallback((state: RunState) => {
    setRun(state);
    setNodes((ns) =>
      ns.map((n) => {
        const s = state.steps[n.id];
        return { ...n, data: { ...n.data, run: s ? { status: s.status, itemCount: s.itemCount, error: s.error } : undefined } };
      }),
    );
  }, []);

  const runTest = async () => {
    setBusy("run");
    try {
      await flush();
      const res = await runWorkflowNow(workflow.id, "test");
      if (!res.ok) {
        notify.error(res.message);
        return;
      }
      setNodeTests({});
      const started = Date.now();
      for (;;) {
        const detail = await getRunDetail(res.runId);
        if (detail) {
          applyRun({
            runId: res.runId,
            status: detail.run.status,
            error: detail.run.error,
            steps: Object.fromEntries(
              detail.steps.map((s) => [
                s.nodeId,
                { status: s.status, itemCount: s.itemCount, error: s.error, output: s.output as NodeResult | null },
              ]),
            ),
          });
          if (TERMINAL.has(detail.run.status)) {
            if (detail.run.status === "succeeded") notify.success("Testul s-a încheiat.");
            else notify.error(detail.run.error ?? "Testul a eșuat.");
            return;
          }
        }
        if (Date.now() - started > 120_000) {
          notify.warning("Testul durează mai mult; urmăriți-l în Rulări.");
          return;
        }
        await new Promise((r) => setTimeout(r, 1200));
      }
    } finally {
      setBusy(null);
    }
  };

  const outputs = React.useMemo(() => {
    const out: Record<string, NodeResult | null> = {};
    for (const [id, s] of Object.entries(run?.steps ?? {})) out[id] = s.output;
    for (const [id, t] of Object.entries(nodeTests)) if (t.output) out[id] = t.output;
    return out;
  }, [run, nodeTests]);

  const testNode = async (id: string) => {
    setTestingNode(id);
    try {
      await flush();
      const items: Item[] = graph.edges
        .filter((e) => e.to === id)
        .flatMap((e) => outputs[e.from]?.[e.fromPort] ?? [])
        .slice(0, 200);
      const res = await testNodeAction(workflow.id, id, items);
      if ("output" in res) setNodeTests((t) => ({ ...t, [id]: { output: res.output, error: null } }));
      else setNodeTests((t) => ({ ...t, [id]: { output: null, error: res.message } }));
    } finally {
      setTestingNode(null);
    }
  };

  // ---- publish / status / rename / versions -------------------------------------
  const publish = async () => {
    setBusy("publish");
    try {
      await flush();
      const res = await publishWorkflowAction(workflow.id);
      if ("version" in res) {
        notify.success(`Publicat: versiunea ${res.version}.`);
        setStatus("active");
        setPublished(true);
      } else if ("issues" in res) {
        setIssues(res.issues);
        notify.error(res.issues[0]?.message ?? "Workflow-ul are probleme.");
      } else {
        notify.error(res.message);
      }
    } finally {
      setBusy(null);
    }
  };

  const toggleStatus = async () => {
    const next = status === "active" ? "paused" : "active";
    const res = await setWorkflowStatusAction(workflow.id, next);
    if (res.ok) setStatus(next);
    else notify.error(res.message);
  };

  const rename = async () => {
    const n = name.trim();
    if (!n || n === workflow.name) return;
    const res = await renameWorkflowAction(workflow.id, { name: n });
    if (!res.ok) notify.error(res.message);
  };

  const [versions, setVersions] = React.useState<{ id: string; version: number; createdAt: Date }[] | null>(null);
  const restore = async (versionId: string) => {
    const res = await restoreVersionAction(workflow.id, versionId);
    if (!res.ok) return notify.error(res.message);
    const wf = await getWorkflowDetail(workflow.id);
    if (wf) {
      savedKey.current = JSON.stringify(wf.draftGraph);
      load(wf.draftGraph);
      notify.success("Versiunea a fost adusă în ciornă.");
    }
  };

  const arrange = () => {
    const pos = autoLayout(graph, (t) => defs.get(t)?.category === "trigger");
    setNodes((ns) => ns.map((n) => ({ ...n, position: pos[n.id] ?? n.position })));
    setTimeout(() => flow.fitView({ padding: 0.2 }), 50);
  };

  // ---- render -------------------------------------------------------------------
  const selected = nodes.find((n) => n.id === selectedId) ?? null;
  const panelResult = selected
    ? nodeTests[selected.id]
      ? { output: nodeTests[selected.id].output, error: nodeTests[selected.id].error }
      : run?.steps[selected.id]
        ? { output: run.steps[selected.id].output, status: run.steps[selected.id].status, error: run.steps[selected.id].error }
        : null
    : null;
  const byCategory = Object.entries(catalog.categories).map(([key, label]) => ({
    key,
    label,
    nodes: catalog.nodes.filter((n) => n.category === key),
  }));

  return (
    <CatalogContext.Provider value={defs}>
      {/* Fills the page column under the platform top bar (not the whole
          screen, which pushed the bottom out of reach); each side panel
          scrolls on its own. */}
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center gap-3 border-b border-border px-4">
          <Link href="/platform/automations" aria-label="Înapoi la Automatizări" className="text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" />
          </Link>
          <NMInput
            aria-label="Numele workflow-ului"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={rename}
            className="max-w-72 border-transparent py-1.5 text-sm hover:border-border"
          />
          <WorkflowStatusBadge status={status} />
          <span className="font-mono text-[11px] uppercase text-muted-foreground">
            {saveState === "saved" ? "Salvat" : saveState === "saving" ? "Se salvează…" : "Modificări nesalvate"}
          </span>
          <div className="ml-auto flex items-center gap-2">
            <NMButton variant="ghost" size="sm" onClick={undo} disabled={!historySize.past} aria-label="Anulează">
              <Undo2 aria-hidden />
            </NMButton>
            <NMButton variant="ghost" size="sm" onClick={redo} disabled={!historySize.future} aria-label="Refă">
              <Redo2 aria-hidden />
            </NMButton>
            <NMButton variant="ghost" size="sm" onClick={arrange}>
              <LayoutGrid aria-hidden /> Aranjează
            </NMButton>
            <Popover onOpenChange={(open) => open && getVersions(workflow.id).then((v) => setVersions(v ?? []))}>
              <PopoverTrigger asChild>
                <NMButton variant="ghost" size="sm">
                  <History aria-hidden /> Versiuni
                </NMButton>
              </PopoverTrigger>
              <PopoverContent align="end" className="w-72 rounded-none p-0 font-mono">
                {!versions ? (
                  <p className="p-3 text-xs text-muted-foreground">Se încarcă…</p>
                ) : versions.length === 0 ? (
                  <p className="p-3 text-xs text-muted-foreground">Nicio versiune publicată încă.</p>
                ) : (
                  <ul className="max-h-72 overflow-y-auto">
                    {versions.map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-2 border-b border-border-muted px-3 py-2 text-xs">
                        <span>
                          v{v.version} · {new Date(v.createdAt).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short" })}
                        </span>
                        <button type="button" className="text-[11px] uppercase text-primary" onClick={() => restore(v.id)}>
                          Restaurează
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </PopoverContent>
            </Popover>
            <NMButton variant="ghost" size="sm" className="group" onClick={runTest} disabled={busy !== null}>
              <PulseIcon icon={Play} tone="primary" pulse={busy !== "run"} /> {busy === "run" ? "Rulează…" : "Rulează test"}
            </NMButton>
            {published && (
              <NMButton
                variant="ghost"
                size="sm"
                className="group"
                onClick={toggleStatus}
                aria-label={status === "active" ? "Pune pe pauză (acum este activ)" : "Activează (acum este pe pauză)"}
              >
                {status === "active" ? <PulseIcon icon={Pause} tone="warning" /> : <PulseIcon icon={Play} tone="success" />}
                {status === "active" ? "Pauză" : "Activează"}
              </NMButton>
            )}
            <NMButton size="sm" onClick={publish} disabled={busy !== null}>
              <Rocket aria-hidden /> {busy === "publish" ? "Se publică…" : "Publică"}
            </NMButton>
          </div>
        </header>

        <div className="flex min-h-0 flex-1">
          <aside className="w-56 shrink-0 overflow-y-auto border-r border-border bg-surface-card p-3" aria-label="Noduri">
            {byCategory.map((c) =>
              c.nodes.length ? (
                <section key={c.key} className="mb-4">
                  <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">{c.label}</p>
                  <ul className="grid gap-1">
                    {c.nodes.map((n) => (
                      <li key={n.type}>
                        <button
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData(DRAG_TYPE, n.type);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onClick={() => addNode(n.type)}
                          title={n.description}
                          className="w-full cursor-grab border border-border bg-card px-2 py-1.5 text-left font-mono text-xs hover:border-primary active:cursor-grabbing"
                        >
                          {n.label}
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null,
            )}
          </aside>

          <div
            className="relative min-w-0 flex-1"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(DRAG_TYPE)) e.preventDefault();
            }}
            onDrop={(e) => {
              const type = e.dataTransfer.getData(DRAG_TYPE);
              if (!type) return;
              e.preventDefault();
              addNode(type, flow.screenToFlowPosition({ x: e.clientX, y: e.clientY }));
            }}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              isValidConnection={isValidConnection}
              onSelectionChange={({ nodes: sel }) => setSelectedId(sel.length === 1 ? sel[0].id : null)}
              deleteKeyCode={["Backspace", "Delete"]}
              colorMode={theme === "dark" ? "dark" : "light"}
              defaultEdgeOptions={{ style: { strokeWidth: 1.5 } }}
              fitView
              fitViewOptions={{ padding: 0.3, maxZoom: 1 }}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={24} />
              <Controls showInteractive={false} />
              <MiniMap pannable zoomable className="!rounded-none" />
            </ReactFlow>

            {issues.length > 0 && (
              <div className="absolute bottom-4 left-4 max-w-sm border border-warning bg-warning-soft p-3 font-mono text-xs">
                <p className="mb-1 uppercase tracking-[0.04em]">De rezolvat înainte de publicare</p>
                <ul className="grid gap-1">
                  {issues.slice(0, 6).map((i, k) => (
                    <li key={k}>
                      {i.nodeId ? (
                        <button type="button" className="text-left underline" onClick={() => setSelectedId(i.nodeId!)}>
                          {i.message}
                        </button>
                      ) : (
                        i.message
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <aside
            className={cn("min-h-0 w-96 shrink-0 overflow-y-auto overscroll-contain border-l border-border bg-card", !selected && "hidden lg:block")}
            aria-label="Setările pasului"
          >
            {selected ? (
              <NodePanel
                key={selected.id}
                node={selected}
                def={defs.get(selected.data.type)}
                sources={catalog.sources}
                workflowId={workflow.id}
                credentials={catalog.credentials}
                workflows={catalog.workflows.filter((w) => w.id !== workflow.id)}
                fields={expressionFields(graph, selected.id, outputs)}
                takenNames={nodes.filter((n) => n.id !== selected.id).map((n) => n.data.name)}
                onChange={(data) => updateNode(selected.id, data)}
                onDelete={() => deleteNode(selected.id)}
                onTest={() => testNode(selected.id)}
                testing={testingNode === selected.id}
                result={panelResult}
              />
            ) : (
              <div className="grid gap-3 p-6 font-mono text-xs text-muted-foreground">
                <p>Trageți un nod din stânga pe canvas sau apăsați pe el.</p>
                <p>Legați ieșirea unui pas (dreapta) de intrarea următorului (stânga).</p>
                <p>Apăsați pe un pas ca să-i schimbați setările. „Rulează test” nu trimite nimic în afara platformei.</p>
                {run && (
                  <p className="border border-border p-2 text-foreground">
                    Ultimul test: {STATUS_LABEL[run.status] ?? run.status}
                    {run.error ? ` — ${run.error}` : ""}
                  </p>
                )}
              </div>
            )}
          </aside>
        </div>
      </div>
    </CatalogContext.Provider>
  );
}
