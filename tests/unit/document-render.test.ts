import { describe, expect, it } from "vitest";

import {
  DEFERRED_DOCUMENTS,
  DOCUMENT_CATALOGUE,
  ISSUABLE_DOCUMENTS,
} from "@/features/documents/catalogue";
import {
  KNOWN_PLACEHOLDERS,
  placeholdersIn,
  renderDocument,
} from "@/features/documents/render";
import { issueGuard } from "@/features/documents/server/issue";

// W7-c/d (spec §8.4, §8.5). The rules that keep an issued document honest.

describe("renderDocument — an unresolved placeholder is an ERROR", () => {
  it("🔴 refuses rather than rendering a document with holes in it", () => {
    // The failure this exists to prevent: `ctx[k] ?? ""` produces
    // "Diagnostic:  · pacient  născut la data de ." — a legal medical
    // document with holes, issued and handed to a patient, with nothing
    // anywhere having failed.
    const result = renderDocument({
      body: "Pacient {{patient.full_name}}, diagnostic {{visit.diagnoses}}.",
      context: { "patient.full_name": "Ion Popescu" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missing).toEqual(["visit.diagnoses"]);
    expect(result.message).toContain("visit.diagnoses");
  });

  it("treats a blank value as missing, not as a valid empty answer", () => {
    const result = renderDocument({
      body: "Diagnostic: {{visit.diagnoses}}",
      context: { "visit.diagnoses": "   " },
    });
    expect(result.ok).toBe(false);
  });

  it("🔴 refuses an unknown placeholder rather than leaving braces in the PDF", () => {
    // A typo — {{pacient.nume}} for {{patient.full_name}} — would otherwise
    // survive verbatim into a document a patient reads.
    const result = renderDocument({
      body: "Pacient {{pacient.nume}}.",
      context: {},
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.unknown).toEqual(["pacient.nume"]);
  });

  it("renders when everything resolves, and tolerates inner whitespace", () => {
    const result = renderDocument({
      body: "Pacient {{ patient.full_name }} — {{visit.diagnoses}}",
      context: {
        "patient.full_name": "Ion Popescu",
        "visit.diagnoses": "J45.9 — Astm",
      },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.body).toBe("Pacient Ion Popescu — J45.9 — Astm");
  });

  it("requiredFields is checked independently of the body", () => {
    // §8.5's rule, and the reason it matters: a practice that forks a template
    // and deletes {{visit.diagnoses}} from the body must not thereby make the
    // diagnosis optional. The body below references nothing at all.
    const result = renderDocument({
      body: "Text fix, fără marcaje.",
      context: {},
      requiredFields: ["visit.diagnoses", "visit.clinical_summary"],
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.missingRequired).toEqual([
      "visit.diagnoses",
      "visit.clinical_summary",
    ]);
  });

  it("placeholdersIn finds each placeholder once, in order", () => {
    expect(
      placeholdersIn("{{a.b}} {{c.d}} {{a.b}}"),
    ).toEqual(["a.b", "c.d"]);
  });
});

describe("the D1–D11 catalogue (§8.4)", () => {
  it("covers all eleven, split 5 statutory / 6 free-form", () => {
    expect(DOCUMENT_CATALOGUE).toHaveLength(11);
    expect(DEFERRED_DOCUMENTS).toHaveLength(5);
    expect(ISSUABLE_DOCUMENTS).toHaveLength(6);
    expect(DOCUMENT_CATALOGUE.map((d) => d.d)).toEqual([
      "D1", "D2", "D6", "D7", "D9", // statutory
      "D3", "D4", "D5", "D8", "D10", "D11", // free-form
    ]);
  });

  it("🔴 every statutory document has NO body and a stated reason", () => {
    // The deferral is the safety property. An invented CNAS layout renders a
    // document that claims statutory status, reconciles with nothing, and is
    // indistinguishable to a patient from a real one.
    for (const entry of DEFERRED_DOCUMENTS) {
      expect(entry.isOfficialForm, entry.d).toBe(true);
      expect(entry.body, entry.d).toBeNull();
      expect(entry.deferredReason, entry.d).toBeTruthy();
    }
  });

  it("no free-form document is marked official, and all have bodies", () => {
    for (const entry of ISSUABLE_DOCUMENTS) {
      expect(entry.isOfficialForm, entry.d).toBe(false);
      expect(entry.body, entry.d).toBeTruthy();
    }
  });

  it("every placeholder used in every body is one §8.5 defines", () => {
    // A body is authored text; a typo in one would only surface when a
    // physician tried to issue the document. This catches it at build time.
    const known = new Set<string>(KNOWN_PLACEHOLDERS);
    for (const entry of ISSUABLE_DOCUMENTS) {
      for (const p of placeholdersIn(entry.body!)) {
        expect(known.has(p), `${entry.d} uses unknown {{${p}}}`).toBe(true);
      }
    }
  });

  it("every requiredField is a real placeholder", () => {
    const known = new Set<string>(KNOWN_PLACEHOLDERS);
    for (const entry of DOCUMENT_CATALOGUE) {
      for (const f of entry.requiredFields) {
        expect(known.has(f), `${entry.d} requires unknown ${f}`).toBe(true);
      }
    }
  });

  it("🔴 the attestation does not require or mention a diagnosis", () => {
    // §8.4 D8: "content limited to what the purpose requires". An attestation
    // for a school or an employer must not disclose a diagnosis the purpose
    // does not need — the narrowest document in the catalogue, on purpose.
    const d8 = DOCUMENT_CATALOGUE.find((d) => d.d === "D8")!;
    expect(d8.requiredFields).not.toContain("visit.diagnoses");
    expect(d8.body!).not.toContain("visit.diagnoses");
  });

  it("the private referral requires the question it is asking", () => {
    // §8.4 D4 names it as key content. A referral that does not say what it
    // is asking wastes the receiving colleague's appointment.
    const d4 = DOCUMENT_CATALOGUE.find((d) => d.d === "D4")!;
    expect(d4.requiredFields).toContain("referral.question");
  });
});

describe("issueGuard — the statutory-layout rule (§5.4)", () => {
  const base = {
    id: "t1",
    kind: "medical_letter",
    body: "Salut {{patient.full_name}}",
    requiredFields: [],
    isOfficialForm: false,
    practiceId: null as string | null,
  };

  it("🔴 refuses a practice-authored official form", () => {
    // §5.4: "the platform fills the official form and must not restyle it." A
    // practice template flagged official is the practice's own idea of what
    // the CNAS form looks like — issuing from it produces a document that
    // claims statutory status and does not have it.
    const result = issueGuard(
      { ...base, isOfficialForm: true, practiceId: "practice-1" },
      { "patient.full_name": "Ion" },
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect("statutory" in result && result.statutory).toBe(true);
  });

  it("allows a PLATFORM official form through — it is the prescribed one", () => {
    // The platform row is the official layout, once one is published. Nothing
    // seeds such a row today (the catalogue's statutory five have no body),
    // so this asserts the guard's shape, not a live path.
    const result = issueGuard(
      { ...base, isOfficialForm: true, practiceId: null },
      { "patient.full_name": "Ion" },
    );
    expect(result.ok).toBe(true);
  });

  it("a free-form practice template renders normally", () => {
    const result = issueGuard(
      { ...base, practiceId: "practice-1" },
      { "patient.full_name": "Ion" },
    );
    expect(result.ok).toBe(true);
  });
});
