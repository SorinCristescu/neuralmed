// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// Ticket #85: the sign-up's first step, and an invitation that skips it.

// The OTP input measures itself; jsdom has no ResizeObserver.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

const signUp = {
  status: "missing_requirements",
  ticket: vi.fn(async () => ({ error: null })),
  finalize: vi.fn(async () => ({ error: null })),
  create: vi.fn(async () => ({ error: null })),
  sso: vi.fn(async () => ({ error: null })),
  verifications: { sendEmailCode: vi.fn(async () => ({ error: null })), verifyEmailCode: vi.fn() },
};
const signIn = { status: "needs_identifier", ticket: vi.fn(async () => ({ error: null })), finalize: vi.fn() };
const replace = vi.fn();
vi.mock("@clerk/nextjs", () => ({ useSignUp: () => ({ signUp }), useSignIn: () => ({ signIn }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace }) }));

const { SignUpFlow } = await import("@/components/features/auth/SignUpFlow");

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SignUpFlow", () => {
  it("asks who the account is for, then marks a patient's sign-up", async () => {
    render(<SignUpFlow start={{ step: "choose" }} />);
    expect(screen.getByText("Pentru cine este contul?")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Sunt pacient/ }));
    expect(screen.getByText(/Contul dumneavoastră de pacient/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ana@example.ro" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuă cu email" }));
    await waitFor(() =>
      expect(signUp.create).toHaveBeenCalledWith({ emailAddress: "ana@example.ro", unsafeMetadata: { userType: "patient" } }),
    );
  });

  it("a cabinet's sign-up carries no patient mark", async () => {
    render(<SignUpFlow start={{ step: "choose" }} />);
    fireEvent.click(screen.getByRole("button", { name: /Sunt cabinet sau medic/ }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "dr@cabinet.ro" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuă cu email" }));
    await waitFor(() => expect(signUp.create).toHaveBeenCalledWith({ emailAddress: "dr@cabinet.ro" }));
  });

  it("an invitation skips the question and uses the ticket", async () => {
    render(<SignUpFlow start={{ step: "ticket", ticket: "tkt_1" }} />);
    expect(screen.queryByText("Pentru cine este contul?")).toBeNull();
    await waitFor(() => expect(signUp.ticket).toHaveBeenCalledWith({ ticket: "tkt_1" }));
  });
});
