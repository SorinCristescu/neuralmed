import type { PlaceholderKey } from "@/features/documents/render";

// The D1–D11 document catalogue (W7-d, spec §8.4 :938-956).
//
// ── SIX ARE BUILT, FIVE ARE DEFERRED, AND THE SPLIT IS THE SPEC'S OWN ──────
// §8.4 divides the eleven into two regimes:
//
//   statutory CNAS forms (D1, D2, D6, D7, D9) — "layout and content are
//     prescribed; the platform fills the official form and must not restyle
//     it";
//   free-form professional documents (D3, D4, D5, D8, D10, D11) — the
//     practice's letterhead and wording.
//
// The statutory five carry a body here of `null` and ship with NO template.
// That is not an omission to be fixed by writing a plausible layout: the
// prescribed layouts and the series/number ALLOCATION scheme under the new
// PIAS are unpublished (state-platform-alignment.md §3.5, verified at the
// access date recorded there). A body invented now would render a document
// that claims statutory status, reconciles with nothing, and is
// indistinguishable to a patient from a real one. issueGuard() refuses them.
//
// ⚠️ THE COLUMNS EXIST AND THE ISSUING PATH DOES NOT. A practice can RECORD a
// series and number it was issued (0067: cnas_series, cnas_number, series,
// number). Nothing generates one. That asymmetry is the deliberate shape:
// recording a real number is useful today, and inventing one never becomes
// useful.
//
// ── WHAT `requiredFields` IS FOR ───────────────────────────────────────────
// §8.5: "document_template.required_fields is validated before rendering — a
// referral missing the diagnosis or the clinical summary cannot be issued."
// It is checked INDEPENDENTLY of what the body references, so a practice that
// forks a template and deletes {{visit.diagnoses}} from the body does not
// thereby make the diagnosis optional. Every entry below therefore lists what
// the DOCUMENT needs, not what its body happens to mention.

export type DocumentKind =
  | "specialist_referral"
  | "paraclinical_referral"
  | "medical_letter"
  | "private_referral"
  | "investigation_recommendation"
  | "hospitalisation_referral"
  | "sick_leave"
  | "medical_attestation"
  | "device_recommendation"
  | "visit_summary"
  | "second_opinion";

export type CatalogueEntry = {
  /** The §8.4 row number, so this file and the spec table stay checkable. */
  d: string;
  kind: DocumentKind;
  name: string;
  /** true = CNAS statutory: layout prescribed, must not be restyled. */
  isOfficialForm: boolean;
  requiredFields: PlaceholderKey[];
  /**
   * The template body. `null` for the statutory five — see the header. A null
   * body is why they cannot be seeded, and the reason is `deferredReason`.
   */
  body: string | null;
  deferredReason?: string;
};

const PARTIES = `{{practice.name}}
{{practice.address}}

Medic: {{physician.full_name}} — {{physician.specialty}}
Parafa: {{physician.parafa}}

Pacient: {{patient.full_name}}
Data nașterii: {{patient.birth_date}}
Data consultației: {{visit.date}}`;

const DEFERRED =
  "Macheta prescrisă și schema de alocare serie/număr nu sunt publicate " +
  "pentru noul PIAS (state-platform-alignment.md §3.5). Un corp inventat ar " +
  "produce un document care pretinde caracter statutar fără a-l avea.";

export const DOCUMENT_CATALOGUE: CatalogueEntry[] = [
  // ── Statutory: schema only, no body, no issuing path ─────────────────────
  {
    d: "D1",
    kind: "specialist_referral",
    name: "Bilet de trimitere către specialist",
    isOfficialForm: true,
    requiredFields: [
      "patient.full_name",
      "patient.cnp",
      "patient.insurance.status",
      "practice.contract_code",
      "physician.parafa",
      "visit.diagnoses",
      "referral.target_specialty",
    ],
    body: null,
    deferredReason: DEFERRED,
  },
  {
    d: "D2",
    kind: "paraclinical_referral",
    name: "Bilet de trimitere pentru investigații paraclinice",
    isOfficialForm: true,
    requiredFields: [
      "patient.full_name",
      "patient.cnp",
      "patient.insurance.status",
      "practice.contract_code",
      "physician.parafa",
      "visit.diagnoses",
      "referral.requested_items",
    ],
    body: null,
    deferredReason: DEFERRED,
  },
  {
    d: "D6",
    kind: "hospitalisation_referral",
    name: "Bilet de internare",
    isOfficialForm: true,
    requiredFields: [
      "patient.full_name",
      "patient.cnp",
      "physician.parafa",
      "visit.diagnoses",
      "visit.clinical_summary",
    ],
    body: null,
    deferredReason: DEFERRED,
  },
  {
    d: "D7",
    kind: "sick_leave",
    name: "Certificat de concediu medical",
    isOfficialForm: true,
    requiredFields: [
      "patient.full_name",
      "patient.cnp",
      "physician.parafa",
      "visit.diagnoses",
      "issued.series",
      "issued.number",
    ],
    body: null,
    // Sharper than the generic reason: this one carries a statutory indemnity.
    deferredReason:
      DEFERRED +
      " Certificatul de concediu medical determină și indemnizația plătită — " +
      "un formular neconform nu este doar respins, ci lasă pacientul fără drept.",
  },
  {
    d: "D9",
    kind: "device_recommendation",
    name: "Recomandare dispozitiv medical",
    isOfficialForm: true,
    requiredFields: [
      "patient.full_name",
      "patient.cnp",
      "patient.insurance.status",
      "physician.parafa",
      "visit.diagnoses",
    ],
    body: null,
    deferredReason: DEFERRED,
  },

  // ── Free-form: built ──────────────────────────────────────────────────────
  {
    d: "D3",
    kind: "medical_letter",
    name: "Scrisoare medicală către medicul de familie",
    isOfficialForm: false,
    requiredFields: [
      "patient.full_name",
      "physician.full_name",
      "visit.date",
      "visit.diagnoses",
      "visit.clinical_summary",
    ],
    body: `SCRISOARE MEDICALĂ

${PARTIES}

Stimate coleg,

Vă transmit datele consultației de mai sus.

CONSTATĂRI
{{visit.clinical_summary}}

DIAGNOSTIC
{{visit.diagnoses}}

RECOMANDĂRI ȘI URMĂRIRE
{{referral.question}}

Cu stimă,
{{physician.full_name}}
{{physician.specialty}} — parafa {{physician.parafa}}`,
  },
  {
    d: "D4",
    kind: "private_referral",
    name: "Scrisoare de trimitere (privat)",
    isOfficialForm: false,
    requiredFields: [
      "patient.full_name",
      "physician.full_name",
      "visit.diagnoses",
      "visit.clinical_summary",
      // §8.4 D4 names "the specific question being asked" as key content. A
      // referral that does not say what it is asking wastes the receiving
      // colleague's appointment, so it is required rather than optional.
      "referral.question",
    ],
    body: `SCRISOARE DE TRIMITERE

${PARTIES}

Către: {{referral.target_specialty}}

MOTIVUL TRIMITERII
{{referral.question}}

REZUMAT CLINIC
{{visit.clinical_summary}}

DIAGNOSTIC
{{visit.diagnoses}}

Cu stimă,
{{physician.full_name}}
{{physician.specialty}} — parafa {{physician.parafa}}`,
  },
  {
    d: "D5",
    kind: "investigation_recommendation",
    name: "Recomandare investigații (privat)",
    isOfficialForm: false,
    requiredFields: [
      "patient.full_name",
      "physician.full_name",
      "referral.requested_items",
      "visit.diagnoses",
    ],
    body: `RECOMANDARE INVESTIGAȚII

${PARTIES}

INVESTIGAȚII RECOMANDATE
{{referral.requested_items}}

CONTEXT CLINIC
{{visit.diagnoses}}

{{referral.question}}

{{physician.full_name}}
{{physician.specialty}} — parafa {{physician.parafa}}`,
  },
  {
    d: "D8",
    kind: "medical_attestation",
    name: "Adeverință medicală",
    isOfficialForm: false,
    // ⚠️ §8.4 D8: "content limited to what the purpose requires". The
    // attestation deliberately does NOT require visit.diagnoses, and its body
    // does not reference it: an attestation for a school or an employer must
    // not disclose a diagnosis the purpose does not need. The narrowest
    // document in the catalogue, on purpose.
    requiredFields: ["patient.full_name", "physician.full_name", "issued.date"],
    body: `ADEVERINȚĂ MEDICALĂ

${PARTIES}

Prin prezenta se adeverește că pacientul {{patient.full_name}} a fost
consultat la data de {{visit.date}}.

{{referral.question}}

Eliberată la {{issued.date}}, pentru a servi la nevoie.

{{physician.full_name}}
{{physician.specialty}} — parafa {{physician.parafa}}`,
  },
  {
    d: "D10",
    kind: "visit_summary",
    name: "Rezumat post-consultație pentru pacient",
    isOfficialForm: false,
    // §8.4 D10: "generated only from the confirmed note". That is not a
    // property of this entry — it is buildVisitContext(), which reads
    // tier2.notes and refuses a visit without one, for every kind alike.
    requiredFields: ["patient.full_name", "visit.date", "visit.clinical_summary"],
    body: `REZUMATUL CONSULTAȚIEI

Pacient: {{patient.full_name}}
Data: {{visit.date}}
Medic: {{physician.full_name}}

CE AM DISCUTAT
{{visit.clinical_summary}}

RECOMANDĂRI
{{referral.question}}

Dacă starea dumneavoastră se schimbă sau aveți nelămuriri, contactați
cabinetul: {{practice.name}}, {{practice.address}}.`,
  },
  {
    d: "D11",
    kind: "second_opinion",
    name: "Dosar pentru a doua opinie",
    isOfficialForm: false,
    requiredFields: [
      "patient.full_name",
      "physician.full_name",
      "visit.clinical_summary",
      "visit.diagnoses",
      "referral.question",
    ],
    body: `SOLICITARE A DOUA OPINIE

${PARTIES}

Prezentul dosar este transmis EXPRES ca solicitare de a doua opinie.

ÎNTREBAREA ADRESATĂ
{{referral.question}}

REZUMAT CLINIC
{{visit.clinical_summary}}

DIAGNOSTIC ACTUAL
{{visit.diagnoses}}

INVESTIGAȚII ANEXATE
{{referral.requested_items}}

{{physician.full_name}}
{{physician.specialty}} — parafa {{physician.parafa}}`,
  },
];

/** The six free-form documents that can actually be issued today. */
export const ISSUABLE_DOCUMENTS = DOCUMENT_CATALOGUE.filter(
  (d) => d.body !== null,
);

/** The five statutory documents deferred on the unpublished PIAS spec. */
export const DEFERRED_DOCUMENTS = DOCUMENT_CATALOGUE.filter(
  (d) => d.body === null,
);

export function documentEntry(kind: DocumentKind): CatalogueEntry | undefined {
  return DOCUMENT_CATALOGUE.find((d) => d.kind === kind);
}
