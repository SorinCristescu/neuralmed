import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { runGraph, type EngineStore, type StepLike } from "@/features/workflows/engine";
import { defineNode, NodeSettingsError, type NodeDef } from "@/features/workflows/registry";
import type { NodeResult, WorkflowGraph } from "@/features/workflows/types";

// The workflow runner (docs/plans/automatizari.md, step 8), with a fake
// Inngest step and an in-memory store.

const sent: string[] = [];
const defs: Record<string, NodeDef<unknown>> = {
  "trigger.manual": defineNode({
    type: "trigger.manual", label: "T", category: "trigger", description: "t",
    params: z.object({}), fields: [], inputs: [], outputs: ["main"], sideEffect: "none",
    execute: async (ctx) => ({ main: [ctx.scope().trigger] }),
  }) as NodeDef<unknown>,
  explode: defineNode({
    type: "explode", label: "E", category: "data", description: "e",
    params: z.object({}), fields: [], inputs: ["main"], outputs: ["main"], sideEffect: "none",
    execute: async () => ({ main: [{ n: 1, s: "a" }, { n: 5, s: "b" }, { n: 9, s: "c" }] }),
  }) as NodeDef<unknown>,
  split: defineNode({
    type: "split", label: "S", category: "logic", description: "s",
    params: z.object({ over: z.coerce.number() }), fields: [], inputs: ["main"], outputs: ["true", "false"], sideEffect: "none",
    execute: async (ctx, items) => ({
      true: items.filter((i) => Number(i.n) > ctx.params(i).over),
      false: items.filter((i) => Number(i.n) <= ctx.params(i).over),
    }),
  }) as NodeDef<unknown>,
  send: defineNode({
    type: "send", label: "Send", category: "send", description: "x",
    params: z.object({ to: z.string() }), fields: [], inputs: ["main"], outputs: ["main"], sideEffect: "external",
    execute: async (ctx, items) => {
      for (const it of items) {
        const p = ctx.params(it);
        await ctx.external(`to ${p.to}`, async () => sent.push(p.to));
      }
      return { main: items };
    },
  }) as NodeDef<unknown>,
  boom: defineNode({
    type: "boom", label: "B", category: "logic", description: "b",
    params: z.object({}), fields: [], inputs: ["main"], outputs: ["main"], sideEffect: "none",
    execute: async () => {
      throw new NodeSettingsError("„Boom”: setare greșită.");
    },
  }) as NodeDef<unknown>,
};

const n = (id: string, type: string, params: Record<string, unknown> = {}, onError?: "stop" | "continue" | "error_port") => ({
  id, type, name: id, params, position: { x: 0, y: 0 }, ...(onError ? { onError } : {}),
});
const e = (from: string, to: string, fromPort = "main", toPort = "main") => ({ from, fromPort, to, toPort });

function memoryStore() {
  const steps = new Map<string, { status: string; output: NodeResult | null; itemCount: number; error: string | null }>();
  const store: EngineStore = {
    saveStep: async (s) => void steps.set(s.nodeId, { status: s.status, output: s.output, itemCount: s.itemCount, error: s.error }),
    loadOutput: async (_run, nodeId) => steps.get(nodeId)?.output ?? null,
  };
  return { store, steps };
}

const step = { run: vi.fn(async (_id: string, fn: () => Promise<unknown>) => fn()) as unknown as StepLike["run"] & ReturnType<typeof vi.fn> };

const run = (graph: WorkflowGraph, mode: "live" | "test" = "live", store = memoryStore()) =>
  runGraph({
    run: { id: "r1", workflowId: "w1", mode, triggerData: { source: "manual" } },
    graph,
    step,
    store: store.store,
    getDef: (t) => defs[t],
    now: () => new Date("2026-10-21T08:00:00Z"),
  }).then((result) => ({ result, steps: store.steps }));

beforeEach(() => {
  sent.length = 0;
  step.run.mockClear();
});

describe("runGraph", () => {
  const branching: WorkflowGraph = {
    nodes: [
      n("t", "trigger.manual"),
      n("data", "explode"),
      n("if", "split", { over: 4 }),
      n("big", "send", { to: "{{ $json.s }}@x.ro" }),
      n("small", "send", { to: "small-{{ $json.s }}" }),
    ],
    edges: [e("t", "data"), e("data", "if"), e("if", "big", "true"), e("if", "small", "false")],
  };

  it("runs nodes in order, routes branches and records every step", async () => {
    const { result, steps } = await run(branching);
    expect(result).toEqual({ status: "succeeded" });
    expect(sent).toEqual(["b@x.ro", "c@x.ro", "small-a"]);
    expect(steps.get("if")?.output).toEqual({ true: [{ n: 5, s: "b" }, { n: 9, s: "c" }], false: [{ n: 1, s: "a" }] });
    expect(steps.get("big")?.itemCount).toBe(2);
    expect(step.run.mock.calls.map((c) => c[0])).toEqual(["node:t", "node:data", "node:if", "node:big", "node:small"]);
  });

  it("test mode runs the same graph without sending", async () => {
    const { result, steps } = await run(branching, "test");
    expect(result.status).toBe("succeeded");
    expect(sent).toEqual([]);
    expect(steps.get("big")?.status).toBe("succeeded");
  });

  it("skips a node whose inputs brought no items", async () => {
    const g: WorkflowGraph = { ...branching, nodes: branching.nodes.map((x) => (x.id === "if" ? n("if", "split", { over: 100 }) : x)) };
    const { steps } = await run(g);
    expect(steps.get("big")?.status).toBe("skipped");
    expect(steps.get("small")?.itemCount).toBe(3);
  });

  it("lets later nodes read earlier nodes by name", async () => {
    const g: WorkflowGraph = {
      nodes: [n("t", "trigger.manual"), n("data", "explode"), n("mail", "send", { to: '{{ $node["data"].json.s }}-{{ $trigger.source }}' })],
      edges: [e("t", "data"), e("data", "mail")],
    };
    await run(g);
    expect(sent).toEqual(["a-manual", "a-manual", "a-manual"]);
  });

  it("a failing node stops the run by default, with the message", async () => {
    const g: WorkflowGraph = {
      nodes: [n("t", "trigger.manual"), n("b", "boom"), n("after", "send", { to: "x" })],
      edges: [e("t", "b"), e("b", "after")],
    };
    const { result, steps } = await run(g);
    expect(result).toEqual({ status: "failed", error: "„Boom”: setare greșită." });
    expect(steps.get("b")?.status).toBe("failed");
    expect(steps.has("after")).toBe(false);
    expect(sent).toEqual([]);
  });

  it("onError continue passes items on; error_port routes them", async () => {
    const cont: WorkflowGraph = {
      nodes: [n("t", "trigger.manual"), n("b", "boom", {}, "continue"), n("after", "send", { to: "x" })],
      edges: [e("t", "b"), e("b", "after")],
    };
    expect((await run(cont)).result.status).toBe("succeeded");
    expect(sent).toEqual(["x"]);

    sent.length = 0;
    const port: WorkflowGraph = {
      nodes: [n("t", "trigger.manual"), n("b", "boom", {}, "error_port"), n("ok", "send", { to: "ok" }), n("bad", "send", { to: "bad" })],
      edges: [e("t", "b"), e("b", "ok"), e("b", "bad", "error")],
    };
    const { steps } = await run(port);
    expect(sent).toEqual(["bad"]);
    expect(steps.get("ok")?.status).toBe("skipped");
    expect(steps.get("bad")?.output?.main[0]).toMatchObject({ error: "„Boom”: setare greșită." });
  });

  it("rethrows unexpected errors so Inngest can retry the step", async () => {
    const g: WorkflowGraph = {
      nodes: [n("t", "trigger.manual"), n("x", "send", { to: "x" })],
      edges: [e("t", "x")],
    };
    defs.flaky = { ...defs.send, type: "flaky", execute: async () => { throw new Error("ECONNRESET"); } };
    const g2 = { ...g, nodes: [n("t", "trigger.manual"), n("x", "flaky", { to: "x" })] };
    await expect(run(g2)).rejects.toThrow("ECONNRESET");
  });

  it("refuses an invalid graph before running anything", async () => {
    const { result } = await run({ nodes: [n("x", "explode")], edges: [] });
    expect(result.status).toBe("failed");
    expect(step.run).not.toHaveBeenCalled();
  });
});
