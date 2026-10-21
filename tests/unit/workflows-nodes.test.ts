import { beforeEach, describe, expect, it, vi } from "vitest";

import { matchesConditions } from "@/features/workflows/conditions";
import { createNodeContext, type NodeDef } from "@/features/workflows/registry";
import type { Item } from "@/features/workflows/types";

// Logic + basic action nodes (docs/plans/automatizari.md, step 7).

const notify = vi.fn(async () => ({ sent: 2 }));
const sendEmail = vi.fn(async () => true);
const recipients = vi.fn(async () => ["sorin@neuralmed.ro", "ana@neuralmed.ro"]);
vi.mock("@/features/platform/server/staffNotify", () => ({ notifyPlatformStaff: notify }));
vi.mock("@/features/notifications/server/email", () => ({ sendViaResend: sendEmail }));
vi.mock("@/features/workflows/server/recipients", () => ({ internalRecipients: recipients }));

const { NODES } = await import("@/features/workflows/nodes");
const byType = (t: string) => NODES.find((n) => n.type === t)!;

function run(type: string, params: Record<string, unknown>, items: Item[], mode: "live" | "test" = "live", inputs?: Record<string, Item[]>) {
  const def = byType(type) as NodeDef<unknown>;
  const ctx = createNodeContext({
    mode,
    runId: "r",
    workflowId: "w",
    trigger: {},
    nodes: {},
    now: new Date("2026-10-21T08:00:00Z"),
    def,
    node: { id: "n", type, name: "Nod", params, position: { x: 0, y: 0 } },
  });
  return def.execute(ctx, items, inputs ?? { main: items });
}

const clients: Item[] = [
  { name: "Pop", status: "past_due", n: 3, created: "2026-10-20T00:00:00Z", tags: ["x"], vip: true },
  { name: "Ionescu", status: "active", n: 12, created: "2026-01-01T00:00:00Z", tags: [], vip: false },
  { name: "Popa", status: "grace", n: "7", created: null, vip: false },
];

beforeEach(() => vi.clearAllMocks());

describe("matchesConditions", () => {
  const now = new Date("2026-10-21T08:00:00Z");
  const m = (column: string, op: string, value?: unknown) =>
    clients.filter((c) => matchesConditions({ combinator: "and", rules: [{ column, op, value } as never] }, c, now)).map((c) => c.name);

  it("handles text, numbers, lists, dates and booleans", () => {
    expect(m("status", "eq", "past_due")).toEqual(["Pop"]);
    expect(m("name", "contains", "pop")).toEqual(["Pop", "Popa"]);
    expect(m("name", "starts_with", "Io")).toEqual(["Ionescu"]);
    expect(m("status", "in", "grace, past_due")).toEqual(["Pop", "Popa"]);
    expect(m("n", "gt", 5)).toEqual(["Ionescu", "Popa"]);
    expect(m("created", "within_last_days", 7)).toEqual(["Pop"]);
    expect(m("created", "empty")).toEqual(["Popa"]);
    expect(m("tags", "empty")).toEqual(["Ionescu", "Popa"]);
    expect(m("vip", "is_true")).toEqual(["Pop"]);
  });

  it("reads nested fields but never the prototype", () => {
    const item = { a: { b: "x" } };
    expect(matchesConditions({ combinator: "and", rules: [{ column: "a.b", op: "eq", value: "x" }] }, item, now)).toBe(true);
    expect(matchesConditions({ combinator: "and", rules: [{ column: "a.constructor", op: "not_empty" }] }, item, now)).toBe(false);
  });

  it("an empty condition list matches everything", () => {
    expect(matchesConditions({ combinator: "or", rules: [] }, clients[0], now)).toBe(true);
  });
});

describe("logic nodes", () => {
  const cond = (column: string, op: string, value?: unknown) => ({ combinator: "and", rules: [{ column, op, value }] });

  it("Filtru keeps matching items", async () => {
    expect((await run("filter", { conditions: cond("n", "lt", 10) }, clients)).main.map((i) => i.name)).toEqual(["Pop", "Popa"]);
  });

  it("Dacă splits into true / false", async () => {
    const out = await run("if", { conditions: cond("status", "eq", "active") }, clients);
    expect(out.true.map((i) => i.name)).toEqual(["Ionescu"]);
    expect(out.false).toHaveLength(2);
  });

  it("conditions may use expressions from the item", async () => {
    const out = await run("filter", { conditions: cond("name", "eq", "{{ $json.name }}") }, clients);
    expect(out.main).toHaveLength(3);
  });

  it("Comutator routes by value, with a fallback port", async () => {
    const out = await run("switch", { value: "{{ $json.status }}", cases: ["active", "grace"] }, clients);
    expect(out.case0.map((i) => i.name)).toEqual(["Ionescu"]);
    expect(out.case1.map((i) => i.name)).toEqual(["Popa"]);
    expect(out.other.map((i) => i.name)).toEqual(["Pop"]);
  });

  it("Setează câmpuri adds or replaces fields", async () => {
    const out = await run("set", { fields: [{ name: "salut", value: "Bună, {{ $json.name }}" }], keepOthers: false }, clients.slice(0, 1));
    expect(out.main).toEqual([{ salut: "Bună, Pop" }]);
    const kept = await run("set", { fields: [{ name: "n", value: "{{ $json.n }}" }], keepOthers: true }, clients.slice(0, 1));
    expect(kept.main[0]).toMatchObject({ name: "Pop", n: 3 });
  });

  it("Îmbină appends or joins two inputs by key", async () => {
    const a = [{ id: 1, name: "Pop" }, { id: 2, name: "Ion" }];
    const b = [{ practiceId: 2, notes: 5 }];
    const appended = await run("merge", { mode: "append" }, [...a, ...b], "live", { a, b });
    expect(appended.main).toHaveLength(3);
    const joined = await run("merge", { mode: "join", keyA: "id", keyB: "practiceId" }, [], "live", { a, b });
    expect(joined.main).toEqual([{ id: 2, name: "Ion", practiceId: 2, notes: 5 }]);
  });

  it("Elimină duplicate and Sortează / Limitează", async () => {
    const dup = [{ e: "a" }, { e: "b" }, { e: "a" }];
    expect((await run("dedupe", { field: "e" }, dup)).main).toEqual([{ e: "a" }, { e: "b" }]);
    const sorted = await run("sort-limit", { field: "n", dir: "desc", limit: 2 }, clients);
    expect(sorted.main.map((i) => i.name)).toEqual(["Ionescu", "Popa"]);
  });
});

describe("action nodes", () => {
  it("Notifică echipa sends one push for all items and passes items on", async () => {
    const out = await run("notify-staff", { title: "Plăți restante", body: "Sunt cabinete cu plata restantă.", url: "/platform/clients" }, clients);
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith({ title: "Plăți restante", body: "Sunt cabinete cu plata restantă.", url: "/platform/clients" });
    expect(out.main).toHaveLength(3);
  });

  it("test mode never notifies", async () => {
    const out = await run("notify-staff", { title: "x", body: "y" }, clients, "test");
    expect(notify).not.toHaveBeenCalled();
    expect(out.main).toHaveLength(3);
  });

  it("Notifică echipa links to Automatizări when no page is given", async () => {
    await run("notify-staff", { title: "x", body: "y" }, clients);
    expect(notify).toHaveBeenCalledWith({ title: "x", body: "y", url: "/platform/automations" });
  });

  it("E-mail goes to internal recipients only, one per item", async () => {
    const out = await run("email", { to: "sorin@neuralmed.ro", subject: "Client {{ $json.name }}", text: "Stare: {{ $json.status }}" }, clients.slice(0, 2));
    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledWith({ to: "sorin@neuralmed.ro", subject: "Client Pop", text: "Stare: past_due" });
    expect(out.main[0]).toMatchObject({ name: "Pop", email: { sent: true } });
    await expect(run("email", { to: "office@client.ro", subject: "s", text: "t" }, clients.slice(0, 1))).rejects.toThrow(/echipa platformei/);
  });

  it("test mode never sends e-mail", async () => {
    const out = await run("email", { to: "sorin@neuralmed.ro", subject: "s", text: "t" }, clients.slice(0, 1), "test");
    expect(sendEmail).not.toHaveBeenCalled();
    expect(out.main[0]).toMatchObject({ email: { simulated: true } });
  });
});
