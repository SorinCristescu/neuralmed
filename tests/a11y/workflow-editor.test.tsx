// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

// Automatizări editor (docs/plans/automatizari.md, step 10): renders, adds a
// node from the palette, shows its settings, and has no WCAG A/AA issues.

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined, push: () => undefined }) }));
const saveDraft = vi.fn(async () => ({ ok: true as const, issues: [] }));
vi.mock("@/features/workflows/server/workflowActions", () => ({
  saveDraftAction: saveDraft,
  getRunDetail: vi.fn(),
  getVersions: vi.fn(async () => []),
  getWorkflowDetail: vi.fn(),
  publishWorkflowAction: vi.fn(),
  renameWorkflowAction: vi.fn(async () => ({ ok: true })),
  restoreVersionAction: vi.fn(),
  runWorkflowNow: vi.fn(),
  setWorkflowStatusAction: vi.fn(),
  testNodeAction: vi.fn(),
}));

beforeAll(() => {
  // jsdom has no layout: React Flow needs these to mount.
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Object.defineProperty(window, "DOMMatrixReadOnly", {
    value: class {
      m22 = 1;
      constructor() {}
    },
  });
});

afterEach(cleanup);

const { NODES } = await import("@/features/workflows/nodes");
const { SOURCES } = await import("@/features/workflows/sources");
const { CATEGORY_LABEL } = await import("@/features/workflows/registry");
const { WorkflowEditor } = await import("@/components/features/platform/automations/WorkflowEditor");

const catalog = {
  categories: CATEGORY_LABEL,
  nodes: NODES.map((n) => ({
    type: n.type,
    label: n.label,
    category: n.category,
    description: n.description,
    fields: n.fields,
    required: n.required ?? [],
    inputs: [...n.inputs],
    outputs: typeof n.outputs === "function" ? null : [...n.outputs],
    portLabels: n.portLabels ?? {},
    sideEffect: n.sideEffect,
  })),
  sources: SOURCES.map((s) => ({
    key: s.key,
    label: s.label,
    description: s.description,
    columns: s.columns.map((c) => ({ key: c.key, label: c.label, type: c.type, personal: !!c.personal, options: c.options ?? [] })),
  })),
  credentials: [],
  workflows: [],
};

const workflow = {
  id: "00000000-0000-4000-8000-000000000001",
  name: "Plăți restante",
  status: "draft",
  activeVersionId: null,
  draftGraph: {
    nodes: [
      { id: "t", type: "trigger.manual", name: "Pornire manuală", params: {}, position: { x: 0, y: 0 } },
      { id: "q", type: "db.select", name: "Clienți", params: { source: "clienti" }, position: { x: 300, y: 0 } },
    ],
    edges: [{ from: "t", fromPort: "main", to: "q", toPort: "main" }],
  },
};

describe("WorkflowEditor", () => {
  it("renders the palette, the nodes and the empty panel", async () => {
    const { container } = render(<WorkflowEditor workflow={workflow} catalog={catalog} />);
    expect(screen.getByRole("button", { name: "Filtru" })).toBeTruthy();
    expect(screen.getByText("Clienți")).toBeTruthy();
    expect(screen.getByText(/Trageți un nod/)).toBeTruthy();

    const results = await axe.run(container, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
      rules: { "color-contrast": { enabled: false } },
    });
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html).join(" | ")}`)).toEqual([]);
  });

  it("adds a node from the palette and opens its settings", async () => {
    render(<WorkflowEditor workflow={workflow} catalog={catalog} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Trimite e-mail" }));
    });
    expect(screen.getByLabelText("Numele pasului")).toBeTruthy();
    expect((screen.getByLabelText("Numele pasului") as HTMLInputElement).value).toBe("Trimite e-mail");
    expect(screen.getByText(/Rulările de test doar simulează/)).toBeTruthy();
  });

  it("refuses a second trigger", async () => {
    render(<WorkflowEditor workflow={workflow} catalog={catalog} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Pornire manuală" }));
    });
    expect(screen.queryByLabelText("Numele pasului")).toBeNull();
  });
});
