// @vitest-environment jsdom

import * as React from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import { TooltipProvider } from "@/components/ui/tooltip";
import { consentGdprContact } from "@/features/forms/starters/consents-ro";

// Contextual hints on forms (#200): in the cabinet, a form's submit says what
// sending does, and while required fields are empty, why it is off.

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes("pointer: fine"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
});
afterEach(cleanup);

describe("FormRenderer submit", () => {
  it("says the required fields are why it is disabled", async () => {
    render(
      <TooltipProvider>
        <FormRenderer
          schema={consentGdprContact.schema}
          onSubmit={() => undefined}
          submitLabel="Trimite (test)"
          submitHint="Doar o probă: nimic nu se salvează"
        />
      </TooltipProvider>,
    );
    const submit = screen.getByRole("button", { name: /Trimite \(test\)/ }) as HTMLButtonElement;
    await waitFor(() => expect(submit.disabled).toBe(true));
    await act(async () => submit.parentElement!.focus());
    expect((await screen.findByRole("tooltip")).textContent).toMatch(/marcate cu \*/);
  });
});
