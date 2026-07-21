// @vitest-environment jsdom

import * as React from "react";
import { cleanup, render } from "@testing-library/react";
import axe from "axe-core";
import { afterEach, describe, expect, it, vi } from "vitest";

// Components under test run outside a Next app router — stub the hook.
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
}));

import { FormRenderer } from "@/components/features/form-renderer/FormRenderer";
import { ReviewQueue } from "@/components/features/dashboard/ReviewQueue";
import { TriageKeywordsCard } from "@/components/features/reception/TriageKeywordsCard";
import { ProcessingRecovery } from "@/components/features/scribe/ProcessingRecovery";
import type { FormSchema } from "@/features/forms/schema";

// TASK-079 (WCAG 2.1 AA) — the axe-core CI check. Renders representative
// interactive surfaces under jsdom and fails on any WCAG-A/AA violation.
// Color-contrast is excluded: jsdom does no layout/painting, so axe cannot
// compute contrast here — contrast is enforced by the design tokens
// (docs/design.md) and the manual pass. Everything structural (labels,
// roles, names, aria misuse) is enforced right here.

async function expectNoViolations(container: HTMLElement) {
  const results = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa"] },
    rules: { "color-contrast": { enabled: false } },
  });
  const summary = results.violations.map(
    (v) => `${v.id}: ${v.help} → ${v.nodes.map((n) => n.html).join(" | ")}`,
  );
  expect(summary).toEqual([]);
}

afterEach(cleanup);

const SCHEMA: FormSchema = {
  title: "Chestionar pre-vizită",
  locale: "ro",
  fields: [
    { key: "sect", type: "section", label: "Simptome" },
    { key: "motiv", type: "textarea", label: "Motivul vizitei", required: true },
    { key: "durata", type: "number", label: "De câte zile aveți simptome?" },
    {
      key: "intensitate",
      type: "scale",
      label: "Intensitatea durerii",
      min: 1,
      max: 10,
    },
    {
      key: "tip",
      type: "select",
      label: "Tipul durerii",
      options: ["surdă", "ascuțită"],
    },
    { key: "fumator", type: "checkbox", label: "Sunteți fumător/fumătoare?" },
  ],
} as unknown as FormSchema;

describe("axe: patient intake form renderer", () => {
  it("has no WCAG A/AA violations", async () => {
    const { container } = render(
      <FormRenderer schema={SCHEMA} onSubmit={() => undefined} />,
    );
    await expectNoViolations(container);
  });
});

describe("axe: review queue (physician home)", () => {
  it("has no WCAG A/AA violations — populated and empty", async () => {
    const now = new Date("2026-07-21T12:00:00Z");
    const { container } = render(
      <ReviewQueue
        now={now}
        items={[
          {
            visitId: "11111111-1111-4111-8111-111111111111",
            patientName: "Ion Popescu",
            visitTypeName: "Consultație",
            draftReadyAt: new Date("2026-07-21T11:30:00Z").toISOString(),
          } as never,
        ]}
      />,
    );
    await expectNoViolations(container);
    cleanup();

    const empty = render(<ReviewQueue now={now} items={[]} />);
    await expectNoViolations(empty.container);
  });
});

describe("axe: triage keyword settings", () => {
  it("has no WCAG A/AA violations", async () => {
    const { container } = render(
      <TriageKeywordsCard
        seeded={[
          { keyword: "durere in piept", removed: false },
          { keyword: "infarct", removed: true },
        ]}
        extraKeywords={["reacție alergică severă"]}
      />,
    );
    await expectNoViolations(container);
  });
});

describe("axe: scribe processing recovery", () => {
  it("has no WCAG A/AA violations", async () => {
    const { container } = render(
      <ProcessingRecovery visitId="11111111-1111-4111-8111-111111111111" />,
    );
    await expectNoViolations(container);
  });
});
