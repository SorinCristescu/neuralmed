// Document template rendering (W7-c, spec §8.5 :966-976).
//
// A document template is a body carrying {{placeholders}}. This module fills
// them, and — more importantly — refuses to fill them when it cannot.
//
// ── THE TWO RULES THAT MAKE THIS SAFE ──────────────────────────────────────
//
// 1. ⚠️ AN UNRESOLVED PLACEHOLDER IS AN ERROR, NEVER AN EMPTY STRING.
//    The tempting implementation is `body.replace(/{{(\w+)}}/g, (_, k) =>
//    ctx[k] ?? "")`. Applied to a referral it silently produces
//
//        "Diagnostic:  · Vă rog să evaluați pacientul  născut la data de ."
//
//    which is a legal medical document with holes in it, issued and handed to
//    a patient, with nothing anywhere having failed. Every placeholder either
//    resolves or the render is refused with the list of what was missing.
//
// 2. ⚠️ AN UNKNOWN PLACEHOLDER IS ALSO AN ERROR. A typo — {{pacient.nume}}
//    for {{patient.full_name}} — would otherwise survive verbatim into the
//    rendered PDF. Leaving braces in an issued document is not a degraded
//    render; it is a defect a patient reads.
//
// The whole module is pure: no database, no clock, no I/O. What the
// placeholders resolve TO is the server half's problem (server/issue.ts), and
// that is what makes "generated only from confirmed content" checkable in one
// place instead of being re-argued per document kind.

/** Every placeholder §8.5 defines. Nothing outside this set may appear. */
export const KNOWN_PLACEHOLDERS = [
  "patient.full_name",
  "patient.cnp",
  "patient.birth_date",
  "patient.address",
  "patient.insurance.status",
  "patient.insurance.house",
  "practice.name",
  "practice.address",
  "practice.contract_code",
  "physician.full_name",
  "physician.specialty",
  "physician.parafa",
  "visit.date",
  "visit.diagnoses",
  "visit.clinical_summary",
  "referral.target_specialty",
  "referral.question",
  "referral.requested_items",
  "issued.date",
  "issued.valid_until",
  "issued.series",
  "issued.number",
] as const;

export type PlaceholderKey = (typeof KNOWN_PLACEHOLDERS)[number];

const KNOWN = new Set<string>(KNOWN_PLACEHOLDERS);

/**
 * Placeholder values. A key may legitimately be absent — a private referral
 * has no CNAS series — which is why `required_fields` on the template, not
 * this type, decides what a given document cannot go without.
 */
export type RenderContext = Partial<Record<PlaceholderKey, string>>;

export type RenderResult =
  | { ok: true; body: string }
  | {
      ok: false;
      /** Placeholders in the body with no value in the context. */
      missing: string[];
      /** Placeholders in the body that §8.5 does not define. */
      unknown: string[];
      /** required_fields the template declares that the context lacks. */
      missingRequired: string[];
      message: string;
    };

// Deliberately permissive about inner whitespace ({{ patient.cnp }}) and
// deliberately strict about the character set: a template author's typo should
// surface as an unknown placeholder, not as text that failed to match the
// pattern and survived into the document unnoticed.
const PLACEHOLDER = /\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g;

/** Every placeholder appearing in a body, in order, deduped. */
export function placeholdersIn(body: string): string[] {
  const found = new Set<string>();
  for (const m of body.matchAll(PLACEHOLDER)) found.add(m[1]);
  return [...found];
}

/**
 * Fill a document body.
 *
 * `requiredFields` is the template's own `required_fields` column (§8.5: "a
 * referral missing the diagnosis or the clinical summary cannot be issued").
 * It is checked INDEPENDENTLY of what the body happens to reference: a
 * template author who deletes {{visit.diagnoses}} from the body must not
 * thereby make the diagnosis optional.
 */
export function renderDocument(input: {
  body: string;
  context: RenderContext;
  requiredFields?: readonly string[];
}): RenderResult {
  const used = placeholdersIn(input.body);
  const unknown = used.filter((p) => !KNOWN.has(p));
  const has = (k: string) => {
    const v = (input.context as Record<string, string | undefined>)[k];
    return typeof v === "string" && v.trim() !== "";
  };
  const missing = used.filter((p) => KNOWN.has(p) && !has(p));
  const missingRequired = (input.requiredFields ?? []).filter((f) => !has(f));

  if (unknown.length > 0 || missing.length > 0 || missingRequired.length > 0) {
    return {
      ok: false,
      missing,
      unknown,
      missingRequired,
      message: buildMessage({ missing, unknown, missingRequired }),
    };
  }

  return {
    ok: true,
    body: input.body.replace(PLACEHOLDER, (_, key: string) =>
      // Non-null: `missing` above is empty, so every key resolves.
      (input.context as Record<string, string>)[key],
    ),
  };
}

// Romanian, and specific about WHICH placeholder — "documentul nu poate fi
// generat" alone would send a physician hunting through a template body.
function buildMessage(p: {
  missing: string[];
  unknown: string[];
  missingRequired: string[];
}): string {
  const parts: string[] = [];
  if (p.missingRequired.length > 0) {
    parts.push(
      `lipsesc date obligatorii: ${p.missingRequired.join(", ")}`,
    );
  }
  if (p.missing.length > 0) {
    parts.push(`câmpuri necompletate: ${p.missing.join(", ")}`);
  }
  if (p.unknown.length > 0) {
    parts.push(`marcaje necunoscute în șablon: ${p.unknown.join(", ")}`);
  }
  return `Documentul nu poate fi generat — ${parts.join("; ")}.`;
}
