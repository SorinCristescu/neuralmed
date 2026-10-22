// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { PreVisitPanel } from "@/components/features/scribe/PreVisitPanel";
import type { FormSchema } from "@/features/forms/schema";

// The visit's pre-consultation panel (plan Pas 5): each questionnaire under
// its own name, when it was filled, open while recording and folded under
// review or the manual note, so it never pushes the note off the screen.

const schema: FormSchema = {
  title: "Chestionar de pre-consultație",
  locale: "ro",
  fields: [
    { key: "motiv", label: "Motivul vizitei", type: "textarea", required: true },
    {
      key: "are_alergii",
      label: "Aveți alergii?",
      type: "select",
      required: true,
      options: [
        { value: "da", label: "Da" },
        { value: "nu", label: "Nu" },
      ],
    },
    { key: "alergii", label: "Alergii", type: "multiselect", required: false },
  ],
} as FormSchema;

const base = {
  title: "Chestionar de pre-consultație",
  submittedAt: "2026-10-21T11:02:00.000Z",
  schema,
  values: { motiv: "Palpitații", are_alergii: "da", alergii: ["SNOMED:1", "free:polen"] },
  codeLabels: { "SNOMED:1": "Penicilină" },
};

afterEach(cleanup);

describe("PreVisitPanel", () => {
  it("names the questionnaire and when the patient filled it", () => {
    render(<PreVisitPanel {...base} />);
    expect(screen.getByRole("heading", { name: "Chestionar de pre-consultație" })).toBeTruthy();
    expect(screen.getByText(/Completat de pacient pe 21 oct\., 14:02/)).toBeTruthy();
  });

  it("shows option labels, catalogue labels and free text", () => {
    render(<PreVisitPanel {...base} />);
    expect(screen.getByText("Palpitații")).toBeTruthy();
    expect(screen.getByText("Da")).toBeTruthy();
    expect(screen.getByText("Penicilină, polen (declarat liber)")).toBeTruthy();
  });

  it("is open by default and folded when asked", () => {
    const { container, unmount } = render(<PreVisitPanel {...base} />);
    expect(container.querySelector("details")?.open).toBe(true);
    unmount();
    const folded = render(<PreVisitPanel {...base} folded />);
    expect(folded.container.querySelector("details")?.open).toBe(false);
  });

  it("renders nothing when no field was answered", () => {
    const { container } = render(<PreVisitPanel {...base} values={{}} />);
    expect(container.innerHTML).toBe("");
  });
});
