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
const followup = vi.hoisted(() => ({
  getFollowupTemplates: vi.fn(async () => ({ ok: true as const, portal: false, templates: [] as { id: string; name: string }[] })),
  scheduleFollowup: vi.fn(async () => ({ ok: true as const, scheduledAt: new Date().toISOString() })),
}));
vi.mock("@/features/followup/server/actions", () => followup);
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

import { FollowupDialog } from "@/components/features/scribe/FollowupDialog";
import { LabResultsPanel } from "@/components/features/lab/LabResultsPanel";
import { executeReadTool } from "@/features/assistant/server/tools.read";
import type { PracticeContext } from "@/lib/auth/context";

// No WhatsApp (ADR-0002): until the patient portal, nothing reaches the
// patient after the visit. The screens say so instead of offering a send.
afterEach(cleanup);

describe("after the note is confirmed", () => {
  it("with the portal on, offers to schedule a follow-up answered there (#93)", async () => {
    followup.getFollowupTemplates.mockResolvedValueOnce({ ok: true, portal: true, templates: [{ id: "t-1", name: "Follow-up cardiologie" }] });
    const onDone = vi.fn();
    render(<FollowupDialog visitId="v-1" open onDone={onDone} />);
    fireEvent.click(await screen.findByRole("button", { name: "Programează follow-up" }));
    await vi.waitFor(() => expect(followup.scheduleFollowup).toHaveBeenCalledWith({ visitId: "v-1", templateId: "t-1", days: 7 }));
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
  });

  it("with the portal off, says the follow-up and the summary come in the portal, with nothing to schedule", async () => {
    const onDone = vi.fn();
    render(<FollowupDialog visitId="v-1" open onDone={onDone} />);
    expect(await screen.findByText(/follow-up-ul.*vine în portal/i)).toBeTruthy();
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
