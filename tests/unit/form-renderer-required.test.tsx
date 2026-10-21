// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import type { FormSchema } from "@/features/forms/schema";
import { consentGdprContact } from "@/features/forms/starters/consents-ro";

// Patient forms (link, legacy intake, kiosk): the submit button stays off
// until every required field is filled — the owner saw «Sunt de acord»
// active on a consent with its required boxes still empty.

afterEach(cleanup);

const button = (name: RegExp) => screen.getByRole("button", { name }) as HTMLButtonElement;
const box = (label: RegExp) => screen.getByRole("checkbox", { name: label }) as HTMLInputElement;

describe("FormRenderer on a patient surface", () => {
  it("keeps «Sunt de acord» off until every required box is ticked; the optional one does not block", async () => {
    const onSubmit = vi.fn();
    render(<FormRenderer schema={consentGdprContact.schema} onSubmit={onSubmit} submitLabel="Sunt de acord" />);

    await waitFor(() => expect(button(/Sunt de acord/).disabled).toBe(true));
    expect(screen.getByText(/Completați câmpurile marcate cu \*/)).toBeTruthy();

    fireEvent.click(box(/contactat de cabinet/));
    await waitFor(() => expect(button(/Sunt de acord/).disabled).toBe(true));

    // The second required clause (withdrawal notice) unlocks it; follow-up stays unticked.
    const required = screen
      .getAllByRole("checkbox")
      .filter((el) => !(el as HTMLInputElement).checked && !/follow-up/.test(el.closest("label")?.textContent ?? ""));
    for (const el of required) fireEvent.click(el);
    await waitFor(() => expect(button(/Sunt de acord/).disabled).toBe(false));
    expect(box(/follow-up/).checked).toBe(false);
    expect(screen.queryByText(/Completați câmpurile marcate cu \*/)).toBeNull();

    fireEvent.click(button(/Sunt de acord/));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  });

  it("locks again when a required box is unticked", async () => {
    const schema: FormSchema = {
      title: "Acord",
      locale: "ro",
      fields: [{ key: "a", label: "Sunt de acord cu A", type: "checkbox", required: true }],
    };
    render(<FormRenderer schema={schema} onSubmit={vi.fn()} />);
    fireEvent.click(box(/cu A/));
    await waitFor(() => expect(button(/Trimite/).disabled).toBe(false));
    fireEvent.click(box(/cu A/));
    await waitFor(() => expect(button(/Trimite/).disabled).toBe(true));
  });

  it("waits for required text too", async () => {
    const schema: FormSchema = {
      title: "Chestionar",
      locale: "ro",
      fields: [{ key: "motiv", label: "Motivul vizitei", type: "text", required: true }],
    };
    render(<FormRenderer schema={schema} onSubmit={vi.fn()} />);
    await waitFor(() => expect(button(/Trimite/).disabled).toBe(true));
    fireEvent.change(screen.getByLabelText(/Motivul vizitei/), { target: { value: "Control" } });
    await waitFor(() => expect(button(/Trimite/).disabled).toBe(false));
  });
});

describe("FormRenderer on a cabinet surface", () => {
  it("does not block the button: fields there may live outside the form (ICD-10 pickers)", async () => {
    const schema: FormSchema = {
      title: "Notă",
      locale: "ro",
      fields: [{ key: "diag", label: "Diagnostic", type: "text", required: true }],
    };
    render(<FormRenderer schema={schema} onSubmit={vi.fn()} surface="cabinet" />);
    await waitFor(() => expect(button(/Trimite/).disabled).toBe(false));
  });
});
