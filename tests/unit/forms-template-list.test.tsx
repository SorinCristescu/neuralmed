// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Formulare (7.6): «Arhivează» sits in the row's menu, not as a loose button
// on every row; an archived row offers «Restaurează».

const refresh = vi.fn();
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push }) }));

const restoreTemplate = vi.fn();
vi.mock("@/features/forms/server/actions", () => ({
  archiveTemplate: vi.fn(),
  createFromStarter: vi.fn(),
  createTemplate: vi.fn(),
  restoreTemplate: (...args: unknown[]) => restoreTemplate(...args),
}));
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));

import { TemplateList, type TemplateListRow } from "@/components/features/form-builder/TemplateList";

const row = (over: Partial<TemplateListRow>): TemplateListRow => ({
  id: "t1",
  kind: "consent",
  name: "Consimțământ GDPR",
  status: "active",
  currentVersion: 1,
  source: "starter_template",
  sourceStarterKey: "gdpr",
  ...over,
});

afterEach(() => {
  cleanup();
  refresh.mockClear();
  push.mockClear();
  restoreTemplate.mockReset();
});

function renderList(templates: TemplateListRow[]) {
  return render(
    <TemplateList templates={templates} canManage manageableKinds={["consent"]} starters={[]} />,
  );
}

describe("TemplateList", () => {
  it("a live row has a menu for its actions, not a loose «Arhivează» button", () => {
    renderList([row({})]);
    expect(screen.queryByRole("button", { name: /^Arhivează/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Acțiuni pentru Consimțământ GDPR" })).toBeTruthy();
  });

  it("an archived row offers «Restaurează» and refreshes the list", async () => {
    restoreTemplate.mockResolvedValue({ ok: true, data: { status: "active" } });
    renderList([row({ id: "a1", status: "archived", name: "Consimțământ vechi" })]);
    fireEvent.click(screen.getByRole("button", { name: "Restaurează Consimțământ vechi" }));
    await waitFor(() => expect(restoreTemplate).toHaveBeenCalledWith({ templateId: "a1" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("restoring when the cabinet has a newer copy opens that copy", async () => {
    restoreTemplate.mockResolvedValue({
      ok: false,
      error: { code: "CONFLICT", message: "copie nouă", existingTemplateId: "n1" },
    });
    renderList([row({ id: "a1", status: "archived", name: "Consimțământ vechi" })]);
    fireEvent.click(screen.getByRole("button", { name: "Restaurează Consimțământ vechi" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/forms/n1"));
  });

  it("a member who cannot manage the kind sees neither", () => {
    render(<TemplateList templates={[row({}), row({ id: "a1", status: "archived" })]} canManage={false} manageableKinds={[]} starters={[]} />);
    expect(screen.queryByRole("button", { name: /^Acțiuni pentru/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Restaurează/ })).toBeNull();
  });
});
