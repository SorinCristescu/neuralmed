import type { FormField, FormSchema } from "@/features/forms/schema";
import type { Starter } from "@/features/forms/starters/types";

// The generic clinical spine (W6, spec §8.3 :913).
//
//   "Every template starts from the generic clinical spine: Reason for
//    presentation → History of present illness → Personal/family history
//    (pulled from cumulative) → Clinical examination → Investigations →
//    Diagnosis (ICD-10) → Treatment plan → Follow-up. The specialty adds and
//    replaces the examination block."
//
// That sentence is a STRUCTURAL claim, not a suggestion, so it is expressed
// structurally here: the spine is one definition, each specialty supplies only
// its examination block, and composeClinicalNote() splices them. A specialty
// template therefore cannot drift from the spine by being edited separately —
// there is only one copy to edit.
//
// ⚠️ WHAT "PULLED FROM CUMULATIVE" MEANS IN THIS CODEBASE, AND WHAT IT DOES
// NOT. §8.3 says personal/family history is pulled from the cumulative record.
// There is no form-field mechanism for that and this module does not invent
// one: the cumulative record reaches the physician through the pre-visit brief
// (getPreVisitBriefForContext) and the patient-record tabs, which read
// tier2.patient_history_item directly. The spine therefore captures only what
// is NEW at this encounter, and says so in the field's own AI instructions —
// re-asking the AI to restate the whole history would duplicate a confirmed
// record into an unconfirmed field, which is the exact direction the
// confirmation gate exists to prevent.
//
// ⚠️ SCORES AND SCALES (§8.3's closing note). A field that RECORDS a score the
// physician determined (NYHA class, a documented scale value) is data capture.
// A field that COMPUTES and INTERPRETS one crosses into decision support and
// belongs under the regulated-software boundary, not in a form. Every scored
// field below is of the first kind — it offers the classes as options and the
// physician picks; nothing here derives a class from other fields.

/** The spine section every specialty examination block is spliced into. */
export const EXAMINATION_SECTION_KEY = "examen_clinic";

// ---------------------------------------------------------------------------
// The spine, in the order §8.3 gives
// ---------------------------------------------------------------------------

const REASON_AND_HISTORY: FormField[] = [
  { key: "anamneza", label: "Anamneză", type: "section", required: false },
  {
    key: "motivul_prezentarii",
    label: "Motivul prezentării",
    type: "textarea",
    required: true,
    aiInstructions:
      "Simptomele și motivul vizitei, așa cum le descrie pacientul. Nu interpreta.",
  },
  {
    key: "istoricul_bolii_actuale",
    label: "Istoricul bolii actuale",
    type: "textarea",
    required: false,
    aiInstructions:
      "Evoluția simptomelor actuale: debut, durată, factori agravanți/amelioranți, tratamente încercate.",
  },
  {
    key: "istoric_relevant_nou",
    label: "Antecedente relevante (noutăți față de dosar)",
    type: "textarea",
    required: false,
    // The deliberate narrowing described in the header.
    aiInstructions:
      "DOAR antecedentele personale, familiale sau chirurgicale menționate NOU în această consultație. Nu repeta istoricul deja cunoscut din dosar.",
  },
];

const INVESTIGATIONS_TO_FOLLOWUP: FormField[] = [
  {
    key: "investigatii",
    label: "Investigații",
    type: "section",
    required: false,
  },
  {
    key: "investigatii_efectuate",
    label: "Investigații efectuate / rezultate discutate",
    type: "textarea",
    required: false,
    aiInstructions:
      "Analize, imagistică sau explorări discutate în consultație, cu rezultatele menționate explicit.",
  },
  {
    key: "investigatii_recomandate",
    label: "Investigații recomandate",
    type: "textarea",
    required: false,
    aiInstructions: "Investigațiile pe care medicul le recomandă de efectuat.",
  },
  {
    key: "concluzii",
    label: "Diagnostic și plan",
    type: "section",
    required: false,
  },
  {
    key: "diagnostic",
    label: "Diagnostic",
    type: "text",
    required: true,
    // ⚠️ The AI proposes SEARCH TERMS; the physician picks a code from the
    // nomenclature. checkFieldAction refuses to confirm raw AI terms
    // (review-gate.ts:99-105) and confirm.ts re-validates every code against
    // tier1.icd10_codes before it reaches the signed note.
    safetyType: "icd10",
    aiInstructions:
      "Termenii de căutare pentru diagnostic, nu coduri. Codificarea o face medicul.",
  },
  {
    key: "plan_terapeutic",
    label: "Plan terapeutic",
    type: "textarea",
    required: false,
    aiInstructions:
      "Recomandările non-medicamentoase și conduita terapeutică generală.",
  },
  {
    key: "tratament",
    label: "Tratament",
    type: "textarea",
    required: false,
    // Per-line confirmation (FR-012). Each medication line is confirmed
    // individually before it can reach tier2.prescription_line (W5).
    safetyType: "medication",
    aiInstructions:
      "Fiecare medicament pe linie separată: denumire, doză, frecvență, durată.",
  },
  {
    key: "urmarire",
    label: "Urmărire",
    type: "textarea",
    required: false,
    aiInstructions:
      "Când revine pacientul, ce se monitorizează și în ce condiții contactează cabinetul.",
  },
];

/**
 * The spine with no specialty block — the template every specialty outside
 * §8.3's ten starts from, "shaped by the physician in the form builder"
 * (§8.3 :934).
 */
export const GENERIC_EXAMINATION: FormField[] = [
  {
    key: "stare_generala",
    label: "Stare generală",
    type: "textarea",
    required: false,
    aiInstructions: "Aspectul general al pacientului, așa cum îl descrie medicul.",
  },
  {
    key: "examen_obiectiv",
    label: "Examen obiectiv",
    type: "textarea",
    required: false,
    aiInstructions:
      "Constatările examenului fizic, pe aparate și sisteme, așa cum sunt dictate.",
  },
];

/**
 * Splice a specialty examination block into the spine.
 *
 * The result is always: reason + history → examination section → the
 * specialty's own fields → investigations → diagnosis → treatment → follow-up.
 * A specialty supplies ONLY the middle; it cannot reorder or drop the spine,
 * which is what makes "every template starts from the spine" true by
 * construction rather than by review.
 */
export function composeClinicalNote(input: {
  /** tier1.specialty.code — the catalogue this template belongs to. */
  specialty: string;
  name: string;
  /** Fields rendered under the "Examen clinic" section. */
  examination: FormField[];
}): Starter {
  const schema: FormSchema = {
    title: input.name,
    locale: "ro",
    fields: [
      ...REASON_AND_HISTORY,
      {
        key: EXAMINATION_SECTION_KEY,
        label: "Examen clinic",
        type: "section",
        required: false,
      },
      ...input.examination,
      ...INVESTIGATIONS_TO_FOLLOWUP,
    ],
  };
  return {
    kind: "clinical_note",
    name: input.name,
    // "" means the generic template, which belongs to no specialty and is the
    // fallback for the ~60 outside §8.3's ten.
    ...(input.specialty ? { specialty: input.specialty } : {}),
    schema,
  };
}
