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
import {
  OutstandingFormList,
  ReadinessBadge,
} from "@/components/features/onboarding/OutstandingWork";
import { IssuedDocumentsPanel } from "@/components/features/documents/IssuedDocumentsPanel";
import { DeclarationReview } from "@/components/features/patients/DeclarationReview";
import { KioskSurface } from "@/components/features/kiosk/KioskSurface";
import { MergeLog } from "@/components/features/form-builder/MergeLog";
import { UpstreamUpdates } from "@/components/features/form-builder/UpstreamUpdates";
import type { FormSchema } from "@/features/forms/schema";
import {
  ComparisonTable,
  FAQ,
  FeatureGrid,
  PageHero,
  ScreenshotPlaceholder,
  StepFlow,
} from "@/components/features/marketing/primitives";
import { LegalPage } from "@/components/features/marketing/pages/legal";
import { LEGAL_DOCS } from "@/components/features/marketing/legal-content";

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

// W9 UI. The readiness badge and its drill-in.
//
// 🔴 The assertion that matters here is NOT the axe pass — it is that the
// glyph is aria-hidden while the meaning lives in text. docs/design.md
// requires colour to be paired with a glyph and never to be the sole cue; the
// screen-reader equivalent of that rule is that the glyph must not be READ,
// or a receptionist hears "black square, in așteptare" on every row.
describe("axe: W9 readiness badge", () => {
  const row = {
    appointmentRef: "a1",
    patientId: "p1",
    pending: 2,
    inOfficeOnly: 1,
    total: 3,
  };

  it("has no WCAG A/AA violations across every state", async () => {
    const { container } = render(
      <div>
        <ReadinessBadge row={row} />
        <ReadinessBadge row={{ ...row, inOfficeOnly: 0 }} />
        <ReadinessBadge row={{ ...row, pending: 0, inOfficeOnly: 0 }} />
        <ReadinessBadge row={undefined} />
      </div>,
    );
    await expectNoViolations(container);
  });

  it("🔴 states its meaning in text, not only in colour", async () => {
    const { container } = render(<ReadinessBadge row={row} />);
    // In-office-only wins over the raw pending count: it is the state chasing
    // the patient cannot clear.
    expect(container.textContent).toContain("La cabinet");
    // The glyph carries no accessible name of its own.
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("▲");
  });

  it("an unknown readiness is not rendered as 'nothing outstanding'", async () => {
    const { container } = render(<ReadinessBadge row={undefined} />);
    expect(container.textContent).toContain("Fără formulare");
    expect(container.textContent).not.toContain("Gata");
  });
});

describe("axe: W9 outstanding form list", () => {
  const forms = [
    {
      id: "f1",
      formName: "Consimțământ înregistrare",
      reason: "consent_missing" as const,
      status: "pending",
      required: true,
      inOfficeOnly: true,
      isConsent: true,
      dueAt: null,
    },
    {
      id: "f2",
      formName: "Chestionar pre-consult",
      reason: "first_visit" as const,
      status: "pending",
      required: false,
      inOfficeOnly: false,
      isConsent: false,
      dueAt: null,
    },
    {
      id: "f3",
      formName: "Consimțământ contact",
      reason: "consent_missing" as const,
      status: "completed",
      required: true,
      inOfficeOnly: false,
      isConsent: true,
      dueAt: null,
    },
  ];

  it("has no WCAG A/AA violations — populated and empty", async () => {
    const { container } = render(<OutstandingFormList forms={forms} />);
    await expectNoViolations(container);

    cleanup();
    const empty = render(<OutstandingFormList forms={[]} />);
    await expectNoViolations(empty.container);
  });

  it("🔴 says in words that an in-office form cannot be chased remotely", async () => {
    const { container } = render(<OutstandingFormList forms={forms} />);
    expect(container.textContent).toContain("Doar la cabinet");
    // And it explains WHY each form was assigned — the engine has eight
    // reasons and "why am I being asked this again" deserves an answer.
    expect(container.textContent).toContain("Prima vizită");
  });
});

// W7 UI. The patient's issued documents.
describe("axe: W7 issued documents panel", () => {
  const docs = [
    {
      id: "d1",
      title: "Scrisoare medicală — 2026-08-01",
      visitId: "v1",
      byteSize: 2048,
      sha256: "a".repeat(64),
      issuedAt: "2026-08-01T09:00:00.000Z",
    },
    {
      id: "d2",
      title: "Recomandare investigații — 2026-07-20",
      visitId: null,
      byteSize: 900_000,
      sha256: null,
      issuedAt: "2026-07-20T14:30:00.000Z",
    },
  ];

  it("has no WCAG A/AA violations — populated and empty", async () => {
    const { container } = render(<IssuedDocumentsPanel documents={docs} />);
    await expectNoViolations(container);

    cleanup();
    const empty = render(<IssuedDocumentsPanel documents={[]} />);
    await expectNoViolations(empty.container);
  });

  it("shows the content hash abbreviated, with the full value available", async () => {
    // A physician asked "is this the document we gave them" needs something to
    // compare against, not a reassurance.
    const { container } = render(<IssuedDocumentsPanel documents={docs} />);
    expect(container.textContent).toContain("aaaaaaaaaaaa");
    expect(container.querySelector('[title^="SHA-256"]')).not.toBeNull();
  });

  it("renders a document with no hash without breaking", async () => {
    // Rows written before the hash existed, or an archive that failed to
    // compute one, must still list — the document was still issued.
    const { container } = render(
      <IssuedDocumentsPanel documents={[docs[1]]} />,
    );
    expect(container.textContent).toContain("Recomandare investigații");
  });
});

// W10-C2 UI. Staff review of what a patient declared.
describe("axe: W10 declaration review", () => {
  const proposals = [
    {
      id: "p1",
      patientId: "pat1",
      target: "demographics",
      payload: { cnp: "1900101123456" },
      submittedAt: "2026-08-01T09:00:00.000Z",
    },
  ];
  const declarations = [
    {
      id: "d1",
      kind: "allergy" as const,
      label: "Peniciline",
      detail: "erupție cutanată",
      recordedAt: "2026-08-01T09:00:00.000Z",
    },
  ];

  it("has no WCAG A/AA violations — populated and empty", async () => {
    const { container } = render(
      <DeclarationReview proposals={proposals} declarations={declarations} />,
    );
    await expectNoViolations(container);

    cleanup();
    const empty = render(
      <DeclarationReview proposals={[]} declarations={[]} />,
    );
    await expectNoViolations(empty.container);
  });

  it("🔴 says an accepted proposal still needs applying by hand", async () => {
    // Accepting records the DECISION; writing the payload straight into
    // tier2.patients would bypass the CNP checksum and the phone normaliser.
    // The physician must know the edit is still theirs to make.
    const { container } = render(
      <DeclarationReview proposals={proposals} declarations={[]} />,
    );
    expect(container.textContent).toContain("modificarea se face apoi în fișă");
  });

  it("labels an unconfirmed declaration with a glyph, not colour alone", async () => {
    const { container } = render(
      <DeclarationReview proposals={[]} declarations={declarations} />,
    );
    expect(container.textContent).toContain("Alergie");
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("▶");
  });
});

// W11 UI. The tablet, in each of its four states.
//
// 🔴 The assertions that matter are about what is ABSENT. §6.5 step 4 requires
// no patient data to remain between sessions, and the idle and locked screens
// are where that is visible: neither may name the person who just used it.
describe("axe: W11 kiosk surface", () => {
  // The tablet is handed the PINNED schema, not a template id: it renders what
  // the server resolved and can never ask for a different form.
  const schema = (title: string) => ({
    title,
    locale: "ro" as const,
    fields: [
      {
        key: "acord",
        label: "Sunt de acord",
        type: "checkbox" as const,
        required: true,
      },
    ],
  });
  const live = {
    state: "live" as const,
    secondsLeft: 600,
    forms: [
      {
        id: "f1",
        isConsent: true,
        title: "Consimțământ contact",
        schema: schema("Consimțământ contact"),
      },
      {
        id: "f2",
        isConsent: false,
        title: "Chestionar pre-consultație",
        schema: schema("Chestionar pre-consultație"),
      },
    ],
  };

  it("has no WCAG A/AA violations in every state", async () => {
    for (const initial of [
      { state: "unenrolled" as const },
      { state: "idle" as const },
      { state: "locked" as const },
      live,
    ]) {
      cleanup();
      const { container } = render(<KioskSurface initial={initial} />);
      await expectNoViolations(container);
    }
  });

  it("🔴 the idle screen carries nothing from the previous session", async () => {
    // §6.5 step 4: "the device returns to a neutral screen with no patient
    // data". The check is that NONE of the live surface survives — not that
    // the word "pacient" is absent, which appears legitimately in the
    // instruction to hand the tablet over.
    const { container } = render(<KioskSurface initial={{ state: "idle" }} />);
    expect(container.textContent).toContain("Pregătit");
    for (const leak of ["Consimțământ", "Completează", "Formularele dumneavoastră"]) {
      expect(container.textContent, leak).not.toContain(leak);
    }
    // And no countdown, which would imply a session is still running.
    expect(container.textContent).not.toMatch(/min\b/);
  });

  it("🔴 the locked screen names nobody", async () => {
    // A locked tablet that still shows whose session it is, is not locked.
    const { container } = render(<KioskSurface initial={{ state: "locked" }} />);
    expect(container.textContent).toContain("blocată");
    expect(container.querySelector("[aria-hidden]")?.textContent).toBe("▲");
  });

  it("tells the patient that a consent is signed personally", async () => {
    // §6.5: "Consent on a kiosk is still consent" — the patient acts, and is
    // told so, because the alternative is staff tapping the box for them.
    const { container } = render(<KioskSurface initial={live} />);
    // Case-insensitive: the sentence reads mid-chip in the list and opens the
    // form view, so what matters is that the patient is TOLD — not where the
    // capital letter falls.
    expect(container.textContent).toMatch(/se semnează personal/i);
  });
});

// W8 UI. Upstream updates and the record of what merged without asking.
describe("axe: W8 upstream updates", () => {
  const ordinary = {
    practiceTemplateId: "t1",
    templateName: "Notă consultație",
    sourceStarterKey: "cardiologie_clinical_note",
    forkedFromVersion: 1,
    upstreamVersionSeen: 1,
    latestVersion: 2,
    changeNote: "Am adăugat un câmp opțional.",
    autoMergeReason: null,
    divergence: { added: ["camp_local"], removed: [], relabelled: [] },
  };
  const mandated = {
    ...ordinary,
    practiceTemplateId: "t2",
    templateName: "Consimțământ date",
    autoMergeReason: "mandated_consent" as const,
    changeNote: "Actualizare impusă de lege.",
  };

  it("has no WCAG A/AA violations", async () => {
    const { container } = render(
      <UpstreamUpdates updates={[ordinary, mandated]} />,
    );
    await expectNoViolations(container);
  });

  it("🔴 an ordinary update offers BOTH choices with equal weight", async () => {
    // §5.5: "Everything else is the practice's choice." A UI that only offered
    // "update" would make the choice nominal.
    const { container } = render(<UpstreamUpdates updates={[ordinary]} />);
    expect(container.textContent).toContain("Păstrez versiunea mea");
    expect(container.textContent).toContain("Preiau actualizarea");
  });

  it("🔴 a mandated update does NOT offer to stay", async () => {
    // It is not a choice the practice has, and offering one would be the
    // dishonest kind of politeness.
    const { container } = render(<UpstreamUpdates updates={[mandated]} />);
    expect(container.textContent).not.toContain("Păstrez versiunea mea");
    expect(container.textContent).toContain("se aplică");
  });

  it("tells the practice their own added fields survive a merge", async () => {
    const { container } = render(<UpstreamUpdates updates={[ordinary]} />);
    expect(container.textContent).toContain("camp_local");
    expect(container.textContent).toContain("se păstrează");
  });
});

describe("axe: W8 merge log", () => {
  const entries = [
    {
      id: "m1",
      templateId: "t1",
      sourceStarterKey: "consent_gdpr_health_data",
      fromVersion: 1,
      toVersion: 2,
      reason: "mandated_consent",
      changeNote: "Actualizare impusă de lege.",
      mergedAt: "2026-08-01T09:00:00.000Z",
    },
  ];

  it("has no WCAG A/AA violations — populated and empty", async () => {
    const { container } = render(<MergeLog entries={entries} />);
    await expectNoViolations(container);

    cleanup();
    const empty = render(<MergeLog entries={[]} />);
    await expectNoViolations(empty.container);
  });

  it("🔴 names what changed and on whose authority", async () => {
    // Without this panel, "we changed your consent form without telling you"
    // and "your consent form was never changed" are the same observable state.
    const { container } = render(<MergeLog entries={entries} />);
    expect(container.textContent).toContain("Actualizare impusă de lege");
    expect(container.textContent).toContain("v1 → v2");
  });

  it("marketing primitives (public site)", async () => {
    const t = { ro: "Titlu", en: "Title" };
    const { container } = render(
      <div id="nm-root" data-lang="ro">
        <PageHero chip={{ number: "01", ro: "Chip", en: "Chip" }} title={t} lead={t} />
        <ScreenshotPlaceholder id="x/y" caption={t} />
        <FeatureGrid items={[{ title: t, body: t, href: "/x" }]} />
        <StepFlow steps={[{ title: t, body: t }]} />
        <FAQ items={[{ q: t, a: t }]} />
        <ComparisonTable
          tiers={["A", "B"]}
          groups={[{ title: t, rows: [{ label: t, cells: [true, false] }] }]}
        />
      </div>,
    );
    await expectNoViolations(container);
  });

  it.each(LEGAL_DOCS.map((d) => [d.slug, d] as const))("legal page %s (public site)", async (_slug, doc) => {
    // The hero's reveal motion asks for reduced motion; jsdom has no matchMedia.
    window.matchMedia ??= (() => ({ matches: true, addEventListener() {}, removeEventListener() {} })) as never;
    const { container } = render(
      <div id="nm-root" data-lang="ro">
        <LegalPage doc={doc} />
      </div>,
    );
    await expectNoViolations(container);
  }, 30_000); // long pages: axe under jsdom takes ~10s on a cold run
});
