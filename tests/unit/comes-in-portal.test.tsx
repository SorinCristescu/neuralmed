// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const lab = vi.hoisted(() => ({
  addLabResult: vi.fn(),
  confirmLabResult: vi.fn(async (input: unknown) => ({ ok: true as const, data: {}, input })),
  deleteLabDocument: vi.fn(),
  searchLabTests: vi.fn(),
  uploadLabDocument: vi.fn(),
}));
vi.mock("@/features/lab/server/actions", () => lab);
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { FollowupDialog } from "@/components/features/scribe/FollowupDialog";
import { LabResultsPanel } from "@/components/features/lab/LabResultsPanel";
import { executeReadTool } from "@/features/assistant/server/tools.read";
import type { PracticeContext } from "@/lib/auth/context";

// No WhatsApp (ADR-0002): until the patient portal, nothing reaches the
// patient after the visit. The screens say so instead of offering a send.
afterEach(cleanup);

describe("after the note is confirmed", () => {
  it("says the follow-up and the summary come in the portal, with nothing to schedule", () => {
    const onDone = vi.fn();
    render(<FollowupDialog open onDone={onDone} />);
    expect(screen.getByText(/follow-up-ul.*vine în portal/i)).toBeTruthy();
    expect(screen.getByText(/rezumatul.*vine în portal/i)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /programează/i })).toBeNull();
    expect(screen.queryByText(/whatsapp/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Am înțeles" }));
    expect(onDone).toHaveBeenCalled();
  });
});

describe("lab results", () => {
  const draft = {
    id: "11111111-1111-4111-8111-111111111111",
    testName: "Glicemie",
    performedByLab: "Synevo",
    collectedAt: "2026-10-20",
    valueText: "95",
    unit: "mg/dL",
    referenceRange: "70-100",
    note: null,
    status: "draft" as const,
    confirmedAt: null,
  };

  it("says only confirmed values reach the portal, and confirms one value at a time (#91)", async () => {
    render(<LabResultsPanel patientId="p-1" initialResults={[draft]} initialDocuments={[]} />);
    expect(screen.getByText(/doar valorile confirmate ajung în portalul pacientului/i)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(screen.queryByText(/whatsapp/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Confirmă valoarea" }));
    await vi.waitFor(() => expect(lab.confirmLabResult).toHaveBeenCalled());
    expect(lab.confirmLabResult).toHaveBeenCalledWith({ resultId: draft.id });
  });
});

describe("the assistant", () => {
  it("answers that the follow-up comes in the portal instead of listing follow-ups", async () => {
    const ctx = { practiceId: "pr-1", memberId: "m-1", role: "physician" } as unknown as PracticeContext;
    expect(await executeReadTool(ctx, "getFollowupsDue", {})).toEqual({ message: "Follow-up-ul vine în portal." });
  });
});
