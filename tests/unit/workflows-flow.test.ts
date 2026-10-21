import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { runGraph, type EngineStore, type StepLike } from "@/features/workflows/engine";
import { createNodeContext, defineNode, NodeError, type NodeDef } from "@/features/workflows/registry";
import type { Item, NodeResult, WorkflowGraph } from "@/features/workflows/types";

// Flow control (docs/plans/automatizari.md, step 15): the engine waits
// between steps on what a node's pause() asks for; test runs never wait.

const openApproval = vi.hoisted(() => vi.fn(async () => "appr-1"));
const expireApproval = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("@/features/workflows/server/approvals", () => ({
  APPROVAL_DECIDED: "workflow/approval.decided",
  openApproval,
  expireApproval,
}));
vi.mock("@/features/platform/server/staffNotify", () => ({ notifyPlatformStaff: vi.fn(async () => ({ sent: 1 })) }));
vi.mock("@/features/workflows/server/runs", () => ({ startRun: vi.fn(async () => "child-1") }));
const dbRows = vi.hoisted(() => [] as unknown[][]);
const chain: Record<string, unknown> = {};
for (const m of ["select", "from", "where", "limit"]) chain[m] = () => chain;
chain.then = (resolve: (v: unknown) => void) => resolve(dbRows.shift() ?? []);
chain.execute = async () => [];
vi.mock("@/lib/db/tier1/client", () => ({ db1: chain }));

const { approvalNode, waitNode, subWorkflowNode } = await import("@/features/workflows/nodes/flow");

const NOW = new Date("2026-10-21T08:00:00Z");

const trigger = defineNode({
  type: "trigger.manual", label: "T", category: "trigger", description: "t",
  params: z.object({}), fields: [], inputs: [], outputs: ["main"], sideEffect: "none",
  execute: async () => ({ main: [{ email: "a@x.ro" }] }),
}) as NodeDef<unknown>;
const sink = defineNode({
  type: "sink", label: "S", category: "send", description: "s",
  params: z.object({}), fields: [], inputs: ["main"], outputs: ["main"], sideEffect: "none",
  execute: async (_c, items) => ({ main: items }),
}) as NodeDef<unknown>;
const defs: Record<string, NodeDef<unknown>> = {
  "trigger.manual": trigger,
  sink,
  wait: waitNode as NodeDef<unknown>,
  approval: approvalNode as NodeDef<unknown>,
};

const n = (id: string, type: string, params: Record<string, unknown> = {}) => ({ id, type, name: id, params, position: { x: 0, y: 0 } });
const e = (from: string, to: string, fromPort = "main") => ({ from, fromPort, to, toPort: "main" });

function harness(step: Partial<StepLike> = {}, cancelled = false) {
  const steps = new Map<string, { status: string; output: NodeResult | null }>();
  const statuses: string[] = [];
  const store: EngineStore = {
    saveStep: async (s) => void steps.set(s.nodeId, { status: s.status, output: s.output }),
    loadOutput: async (_r, id) => steps.get(id)?.output ?? null,
    setStatus: async (_r, s) => void statuses.push(s),
    isCancelled: async () => cancelled,
  };
  const fake: StepLike = { run: async (_id, fn) => fn(), ...step } as StepLike;
  return { store, steps, statuses, step: fake };
}

const run = (graph: WorkflowGraph, h: ReturnType<typeof harness>, mode: "live" | "test" = "live") =>
  runGraph({
    run: { id: "r1", workflowId: "w1", mode, triggerData: {} },
    graph,
    step: h.step,
    store: h.store,
    getDef: (t) => defs[t],
    now: () => NOW,
  });

beforeEach(() => {
  vi.clearAllMocks();
  dbRows.length = 0;
});

describe("Așteaptă", () => {
  const graph = { nodes: [n("t", "trigger.manual"), n("w", "wait", { amount: 2, unit: "days" }), n("s", "sink")], edges: [e("t", "w"), e("w", "s")] };

  it("sleeps until the computed time, marks the run waiting, then goes on", async () => {
    const sleepUntil = vi.fn(async () => undefined);
    const h = harness({ sleepUntil });
    expect(await run(graph, h)).toEqual({ status: "succeeded" });
    expect(sleepUntil).toHaveBeenCalledWith("node:w:wait", "2026-10-23T08:00:00.000Z");
    expect(h.statuses).toEqual(["waiting", "running"]);
    expect(h.steps.get("s")?.status).toBe("succeeded");
  });

  it("does not wait in a test run", async () => {
    const sleepUntil = vi.fn(async () => undefined);
    const h = harness({ sleepUntil });
    expect(await run(graph, h, "test")).toEqual({ status: "succeeded" });
    expect(sleepUntil).not.toHaveBeenCalled();
  });

  it("stops what comes after when the run was cancelled while it waited", async () => {
    const h = harness({ sleepUntil: async () => undefined }, true);
    expect(await run(graph, h)).toEqual({ status: "failed", error: "Rularea a fost anulată." });
    expect(h.steps.has("s")).toBe(false);
  });

  it("refuses more than 30 days", async () => {
    const h = harness({ sleepUntil: async () => undefined });
    const long = { ...graph, nodes: [graph.nodes[0], n("w", "wait", { amount: 31, unit: "days" }), graph.nodes[2]] };
    expect(await run(long, h)).toMatchObject({ status: "failed", error: expect.stringContaining("30 de zile") });
  });
});

describe("Aprobare", () => {
  const graph = {
    nodes: [n("t", "trigger.manual"), n("a", "approval", { title: "Trimitem?", message: "Bună ziua" }), n("yes", "sink"), n("no", "sink")],
    edges: [e("t", "a"), e("a", "yes", "approved"), e("a", "no", "rejected")],
  };

  it("opens an approval, waits for its decision and continues on the approved branch with the edited message", async () => {
    const waitForEvent = vi.fn(async () => ({ data: { approvalId: "appr-1", decision: "approved", message: "Bună ziua!", decidedBy: "u1" } }));
    const h = harness({ waitForEvent });
    expect(await run(graph, h)).toEqual({ status: "succeeded" });
    expect(openApproval).toHaveBeenCalledWith(expect.objectContaining({ runId: "r1", nodeId: "a", title: "Trimitem?", message: "Bună ziua" }));
    expect(waitForEvent).toHaveBeenCalledWith("node:a:wait", {
      event: "workflow/approval.decided",
      if: "async.data.approvalId == 'appr-1'",
      timeout: "72h",
    });
    expect(h.steps.get("yes")?.output?.main?.[0]).toMatchObject({ approval: { decision: "approved", message: "Bună ziua!" } });
    expect(h.steps.get("no")?.status).toBe("skipped");
  });

  it("sends everything down 'respins' when nobody answers in time", async () => {
    const h = harness({ waitForEvent: async () => null });
    expect(await run(graph, h)).toEqual({ status: "succeeded" });
    expect(h.steps.get("no")?.output?.main?.[0]).toMatchObject({ approval: { decision: "expired" } });
    expect(h.steps.get("yes")?.status).toBe("skipped");
  });
});

describe("Sub-workflow", () => {
  it("cannot start its own workflow", async () => {
    const ctx = createNodeContext({
      mode: "live",
      runId: "r1",
      workflowId: "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f",
      node: n("s", "sub-workflow", { workflowId: "0b9f7d0e-6a3b-4c1e-9f55-2d3a1c4b5e6f" }),
      def: subWorkflowNode as NodeDef<unknown>,
      trigger: {},
      nodes: {},
      now: NOW,
    });
    await expect(subWorkflowNode.pause!(ctx as never, [{} as Item])).rejects.toBeInstanceOf(NodeError);
  });
});
