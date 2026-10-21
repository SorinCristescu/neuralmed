// @vitest-environment jsdom

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import { parseFormSchema, type FormSchema } from "@/features/forms/schema";
import { buildFormValuesSchema, isFieldVisible, stripHiddenValues } from "@/features/forms/values";

// Conditional fields: «Casa de asigurări» and «Categoria» appear, and are
// required, only when «Sunteți asigurat?» = Da.

afterEach(cleanup);

const schema: FormSchema = {
  title: "Asigurare",
  locale: "ro",
  fields: [
    {
      key: "asigurat",
      label: "Sunteți asigurat?",
      type: "scale",
      required: true,
      options: [
        { value: "da", label: "Da" },
        { value: "nu", label: "Nu" },
      ],
    },
    { key: "casa", label: "Casa de asigurări", type: "text", required: true, showWhen: { key: "asigurat", equals: ["da"] } },
    { key: "nota", label: "Nota casei", type: "text", required: false, showWhen: { key: "casa", equals: ["CJ"] } },
  ],
};

describe("showWhen in the values validator", () => {
  const v = buildFormValuesSchema(schema);

  it("does not require a hidden field", () => {
    expect(v.safeParse({ asigurat: "nu", casa: "", nota: "" }).success).toBe(true);
  });

  it("requires it once it is shown", () => {
    const r = v.safeParse({ asigurat: "da", casa: "", nota: "" });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0].path).toEqual(["casa"]);
    expect(v.safeParse({ asigurat: "da", casa: "CJ", nota: "" }).success).toBe(true);
  });

  it("chains: a field depending on a hidden field is hidden too", () => {
    const values = { asigurat: "nu", casa: "CJ", nota: "x" };
    expect(isFieldVisible(schema, schema.fields[2], values)).toBe(false);
    expect(stripHiddenValues(schema, values)).toEqual({ asigurat: "nu" });
  });
});

describe("showWhen in the form definition", () => {
  it("must depend on a field above it", () => {
    const bad = { ...schema, fields: [schema.fields[1], schema.fields[0]] };
    const r = parseFormSchema(bad);
    expect(r.success).toBe(false);
    expect(r.error?.issues.some((i) => /Condiția/.test(i.message))).toBe(true);
    expect(parseFormSchema(schema).success).toBe(true);
  });
});

describe("showWhen in the renderer", () => {
  it("shows the dependent field only for the matching answer, and gates the button on it", async () => {
    const onSubmit = vi.fn();
    render(<FormRenderer schema={schema} onSubmit={onSubmit} />);
    const button = () => screen.getByRole("button", { name: /Trimite/ }) as HTMLButtonElement;
    expect(screen.queryByLabelText(/Casa de asigurări/)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Nu" }));
    await waitFor(() => expect(button().disabled).toBe(false));
    expect(screen.queryByLabelText(/Casa de asigurări/)).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "Da" }));
    await waitFor(() => expect(screen.getByLabelText(/Casa de asigurări/)).toBeTruthy());
    await waitFor(() => expect(button().disabled).toBe(true));
    fireEvent.change(screen.getByLabelText(/Casa de asigurări/), { target: { value: "CJ" } });
    await waitFor(() => expect(button().disabled).toBe(false));
  });
});
