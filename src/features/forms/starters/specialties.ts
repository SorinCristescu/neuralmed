import type { FormField } from "@/features/forms/schema";
import type { Starter } from "@/features/forms/starters/types";
import {
  composeClinicalNote,
  GENERIC_EXAMINATION,
} from "@/features/forms/starters/spine";

// The ten priority specialty clinical notes (W6, spec §8.3 :915-932).
//
// ── WHAT THESE ARE, AND WHAT THEY ARE NOT ──────────────────────────────────
// §8.3 gives, per specialty, a list of clinical BLOCKS — "Cranial nerves,
// motor/sensory, reflexes, coordination, gait, cognitive screen, seizure
// diary" — not field definitions. Every block named there has a field below,
// and nothing below exists that §8.3 does not name. Where the spec names a
// block but the platform cannot yet express it, the gap is recorded in this
// header rather than papered over with an approximation.
//
// ⚠️ THESE NEED A CLINICIAN'S REVIEW BEFORE A PRACTICE ADOPTS ONE. The audit
// carries this as open input I-9: turning "foot examination" into a field is a
// transcription, but choosing its option list is a clinical judgement this
// module is not entitled to make on its own. They ship as DRAFTS, like every
// starter (FR-005) — the physician reviews, adapts and publishes. That is the
// existing safeguard, and it is why shipping ten reviewable drafts is better
// than shipping one template and nine gaps.
//
// ── FOUR PLACES WHERE THE SPEC ASKS FOR SOMETHING THE PLATFORM LACKS ───────
//
// 1. "BP series", "HbA1c series", "growth percentiles" — a SERIES is a trend
//    across visits, not a field on one note. tier2.visit_vitals (W4, 0062)
//    exists precisely so vitals trend, and the patient-record tabs query it.
//    The note captures TODAY's value; the series is the query over them. No
//    field below tries to hold a history.
//
// 2. "Photographic attachments" (dermatovenerology) — FIELD_TYPES has no file
//    type (schema.ts:12-22). Images reach the record through the document
//    upload path, which W7 generalises into patient_document. There is
//    deliberately no `fotografii` text field pretending to be an attachment.
//
// 3. "Risk assessment (structured, escalation-typed)" (psychiatry) — 🔴 the
//    one place this module deliberately does NOT follow the spec. "Escalation-
//    typed" means safetyType `red_flag`, and W0 removed `red_flag` from the
//    builder for exactly one reason: it promised the authoring physician "any
//    positive value escalates to the physician" while NO escalation code
//    existed anywhere (audit W0-1). The routing is still undefined — it is
//    open input I-8, and it is why W7 cannot start. Tagging the field
//    `red_flag` here would re-make the removed promise, at the widest possible
//    blast radius, since a starter ships to every practice that adopts it.
//    The field is therefore a plain structured capture, and the risk items are
//    worded so a physician reads them as a record, not as an alarm that
//    someone downstream is watching. It gains the safety type in W7, with the
//    routing, and not before.
//
// 4. "Growth/development (if paediatric)" (endocrinology) — conditional fields
//    do not exist in FormSchema. The field is present and optional; a paediatric
//    endocrinologist keeps it, an adult practice deletes it in the builder.

// ---------------------------------------------------------------------------
// 1 · Medicină de familie
// ---------------------------------------------------------------------------
const FAMILY_MEDICINE: FormField[] = [
  {
    key: "screening_preventiv",
    label: "Screening preventiv efectuat",
    type: "multiselect",
    required: false,
    options: [
      { value: "tensiune", label: "Măsurare tensiune arterială" },
      { value: "glicemie", label: "Glicemie" },
      { value: "colesterol", label: "Profil lipidic" },
      { value: "cancer_col", label: "Screening cancer col uterin" },
      { value: "cancer_san", label: "Screening cancer sân" },
      { value: "cancer_colorectal", label: "Screening cancer colorectal" },
      { value: "acuitate_vizuala", label: "Acuitate vizuală" },
      { value: "audiometrie", label: "Audiometrie" },
    ],
  },
  {
    key: "vaccinari",
    label: "Vaccinări (status și administrate azi)",
    type: "textarea",
    required: false,
    aiInstructions: "Vaccinurile discutate, administrate sau recomandate.",
  },
  {
    key: "boli_cronice_in_evidenta",
    label: "Boli cronice în evidență",
    type: "textarea",
    required: false,
    aiInstructions:
      "Afecțiunile cronice urmărite de cabinet și stadiul lor actual, așa cum sunt discutate.",
  },
  {
    key: "examen_pe_aparate",
    label: "Examen clinic pe aparate (sumar)",
    type: "textarea",
    required: false,
    aiInstructions:
      "Examenul general pe aparate și sisteme, așa cum este dictat. Nu completa aparate nemenționate.",
  },
  {
    key: "context_social_functional",
    label: "Context social și funcțional",
    type: "textarea",
    required: false,
    aiInstructions:
      "Condiții de viață, sprijin familial, autonomie, ocupație — doar dacă sunt menționate.",
  },
];

// ---------------------------------------------------------------------------
// 2 · Cardiologie
// ---------------------------------------------------------------------------
const CARDIOLOGY: FormField[] = [
  {
    key: "factori_de_risc",
    label: "Factori de risc cardiovascular",
    type: "multiselect",
    required: false,
    options: [
      { value: "fumat", label: "Fumat" },
      { value: "hta", label: "Hipertensiune arterială" },
      { value: "diabet", label: "Diabet zaharat" },
      { value: "dislipidemie", label: "Dislipidemie" },
      { value: "obezitate", label: "Obezitate" },
      { value: "sedentarism", label: "Sedentarism" },
      { value: "istoric_familial", label: "Istoric familial de boală coronariană precoce" },
    ],
  },
  {
    // §8.3: "functional class (NYHA/CCS AS RECORDED)". Recorded, not computed —
    // the physician states the class, the form stores it. Nothing derives it.
    key: "clasa_functionala_nyha",
    label: "Clasă funcțională NYHA (așa cum e consemnată)",
    type: "select",
    required: false,
    options: [
      { value: "i", label: "NYHA I" },
      { value: "ii", label: "NYHA II" },
      { value: "iii", label: "NYHA III" },
      { value: "iv", label: "NYHA IV" },
    ],
  },
  {
    key: "clasa_functionala_ccs",
    label: "Clasă funcțională CCS (angină, așa cum e consemnată)",
    type: "select",
    required: false,
    options: [
      { value: "i", label: "CCS I" },
      { value: "ii", label: "CCS II" },
      { value: "iii", label: "CCS III" },
      { value: "iv", label: "CCS IV" },
    ],
  },
  {
    key: "tensiune_sistolica",
    label: "Tensiune arterială sistolică",
    type: "number",
    required: true,
    unit: "mmHg",
  },
  {
    key: "tensiune_diastolica",
    label: "Tensiune arterială diastolică",
    type: "number",
    required: true,
    unit: "mmHg",
  },
  {
    key: "frecventa_cardiaca",
    label: "Frecvență cardiacă",
    type: "number",
    required: true,
    unit: "bpm",
  },
  {
    key: "ritm",
    label: "Ritm",
    type: "select",
    required: false,
    options: [
      { value: "sinusal", label: "Sinusal" },
      { value: "fibrilatie_atriala", label: "Fibrilație atrială" },
      { value: "flutter_atrial", label: "Flutter atrial" },
      { value: "alt_ritm", label: "Alt ritm" },
    ],
  },
  {
    key: "zgomote_sufluri",
    label: "Zgomote cardiace și sufluri",
    type: "textarea",
    required: false,
    aiInstructions: "Doar ce este descris explicit la auscultație.",
  },
  {
    key: "edeme",
    label: "Edeme",
    type: "select",
    required: false,
    options: [
      { value: "absente", label: "Absente" },
      { value: "gambiere", label: "Gambiere" },
      { value: "pana_la_genunchi", label: "Până la genunchi" },
      { value: "generalizate", label: "Generalizate / anasarcă" },
    ],
  },
  {
    key: "ecg",
    label: "ECG — descriere",
    type: "textarea",
    required: false,
    aiInstructions: "Traseul ECG așa cum îl descrie medicul. Nu interpreta.",
  },
  {
    key: "ecocardiografie",
    label: "Ecocardiografie — descriere",
    type: "textarea",
    required: false,
    aiInstructions: "Constatările ecografice menționate, inclusiv FEVS dacă e dictată.",
  },
  {
    key: "status_anticoagulare",
    label: "Status anticoagulare",
    type: "textarea",
    required: false,
    aiInstructions:
      "Anticoagulantul, indicația și monitorizarea (INR dacă e menționat).",
  },
];

// ---------------------------------------------------------------------------
// 3 · Diabet zaharat, nutriție și boli metabolice
// ---------------------------------------------------------------------------
const DIABETES: FormField[] = [
  {
    key: "profil_glicemic",
    label: "Profil glicemic",
    type: "textarea",
    required: false,
    aiInstructions:
      "Valorile glicemice discutate (a jeun, postprandial, automonitorizare), așa cum sunt spuse.",
  },
  {
    key: "hba1c",
    label: "HbA1c (valoarea actuală)",
    type: "number",
    required: false,
    unit: "%",
    // The SERIES is the query over visits, not a field. See the header.
    aiInstructions: "Doar valoarea actuală, dacă e menționată.",
  },
  { key: "greutate", label: "Greutate", type: "number", required: false, unit: "kg" },
  { key: "imc", label: "IMC", type: "number", required: false, unit: "kg/m²" },
  {
    key: "circumferinta_abdominala",
    label: "Circumferință abdominală",
    type: "number",
    required: false,
    unit: "cm",
  },
  {
    key: "regim_terapeutic",
    label: "Regim terapeutic (insulină / oral)",
    type: "textarea",
    required: false,
    aiInstructions:
      "Schema de tratament antidiabetic: preparate, doze, momente de administrare.",
  },
  {
    key: "episoade_hipoglicemie",
    label: "Episoade de hipoglicemie",
    type: "textarea",
    required: false,
    aiInstructions:
      "Frecvența, severitatea și contextul episoadelor hipoglicemice relatate.",
  },
  {
    key: "examen_picior",
    label: "Examenul piciorului",
    type: "textarea",
    required: false,
    aiInstructions:
      "Inspecție, sensibilitate, puls periferic, leziuni — doar ce este descris.",
  },
  {
    key: "screening_retinian_data",
    label: "Data ultimului screening retinian",
    type: "date",
    required: false,
  },
  {
    key: "monitorizare_renala",
    label: "Monitorizare renală",
    type: "textarea",
    required: false,
    aiInstructions:
      "Creatinină, RFG estimată, albuminurie — valorile menționate explicit.",
  },
];

// ---------------------------------------------------------------------------
// 4 · Medicină internă
// ---------------------------------------------------------------------------
const INTERNAL_MEDICINE: FormField[] = [
  {
    key: "examen_pe_aparate",
    label: "Examen clinic pe aparate și sisteme",
    type: "textarea",
    required: false,
    aiInstructions:
      "Examenul complet pe aparate, așa cum este dictat. Nu completa aparate nemenționate.",
  },
  {
    key: "sumar_comorbiditati",
    label: "Sumar comorbidități",
    type: "textarea",
    required: false,
    aiInstructions: "Afecțiunile asociate și stadiul lor, așa cum sunt discutate.",
  },
  {
    key: "revizuire_polimedicatie",
    label: "Revizuirea polimedicației",
    type: "textarea",
    required: false,
    aiInstructions:
      "Observațiile privind numărul de medicamente, interacțiunile sau dublările discutate. Nu propune modificări nespuse.",
  },
];

// ---------------------------------------------------------------------------
// 5 · Endocrinologie
// ---------------------------------------------------------------------------
const ENDOCRINOLOGY: FormField[] = [
  {
    key: "ax_tiroidian",
    label: "Ax tiroidian — constatări",
    type: "textarea",
    required: false,
    aiInstructions: "Simptomatologie și valori tiroidiene menționate.",
  },
  {
    key: "ax_suprarenal",
    label: "Ax suprarenal — constatări",
    type: "textarea",
    required: false,
  },
  {
    key: "ax_gonadal",
    label: "Ax gonadal — constatări",
    type: "textarea",
    required: false,
  },
  {
    key: "palpare_tiroidiana",
    label: "Palpare tiroidiană",
    type: "textarea",
    required: false,
    aiInstructions: "Volum, consistență, noduli, adenopatii — doar ce este descris.",
  },
  {
    key: "istoric_panel_hormonal",
    label: "Panel hormonal — rezultate discutate",
    type: "textarea",
    required: false,
  },
  {
    // Conditional fields do not exist in FormSchema — see the header. Optional,
    // and an adult practice removes it in the builder.
    key: "crestere_dezvoltare",
    label: "Creștere și dezvoltare (pediatric)",
    type: "textarea",
    required: false,
    aiInstructions:
      "Doar pentru pacienți pediatrici: talie, ritm de creștere, stadiu pubertar dacă sunt menționate.",
  },
];

// ---------------------------------------------------------------------------
// 6 · Dermatovenerologie
// ---------------------------------------------------------------------------
const DERMATOLOGY: FormField[] = [
  {
    key: "inventar_leziuni",
    label: "Inventar leziuni (localizare, dimensiune, morfologie, distribuție)",
    type: "textarea",
    required: false,
    aiInstructions:
      "Pentru fiecare leziune: unde, cât de mare, cum arată, cum e distribuită. Doar ce este descris.",
  },
  {
    key: "dermatoscopie",
    label: "Dermatoscopie",
    type: "textarea",
    required: false,
    aiInstructions: "Structurile dermatoscopice descrise. Nu interpreta.",
  },
  {
    key: "fototip",
    label: "Fototip (Fitzpatrick, așa cum e consemnat)",
    type: "select",
    required: false,
    options: [
      { value: "i", label: "I" },
      { value: "ii", label: "II" },
      { value: "iii", label: "III" },
      { value: "iv", label: "IV" },
      { value: "v", label: "V" },
      { value: "vi", label: "VI" },
    ],
  },
  // §8.3 also names "photographic attachments". There is no file field type;
  // images arrive through the document-upload path (W7). See the header — a
  // text field pretending to be an attachment would be worse than its absence.
];

// ---------------------------------------------------------------------------
// 7 · Pediatrie
// ---------------------------------------------------------------------------
const PAEDIATRICS: FormField[] = [
  { key: "greutate", label: "Greutate", type: "number", required: false, unit: "kg" },
  { key: "talie", label: "Talie", type: "number", required: false, unit: "cm" },
  {
    key: "perimetru_cranian",
    label: "Perimetru cranian",
    type: "number",
    required: false,
    unit: "cm",
  },
  {
    // ⚠️ RECORDED, NOT COMPUTED (§8.3's closing note). The percentile the
    // physician states is data capture; deriving one from weight/height and a
    // growth chart would be a computed clinical interpretation.
    key: "percentile_crestere",
    label: "Percentile de creștere (așa cum sunt consemnate)",
    type: "textarea",
    required: false,
    aiInstructions:
      "Percentilele menționate de medic. Nu calcula percentile din greutate și talie.",
  },
  {
    key: "achizitii_dezvoltare",
    label: "Achiziții în dezvoltare",
    type: "textarea",
    required: false,
    aiInstructions: "Repere motorii, de limbaj și sociale discutate.",
  },
  {
    key: "alimentatie",
    label: "Alimentație",
    type: "textarea",
    required: false,
    aiInstructions: "Tipul de alimentație, diversificare, apetit — dacă sunt discutate.",
  },
  {
    key: "status_vaccinal",
    label: "Status vaccinal față de schema națională",
    type: "select",
    required: false,
    options: [
      { value: "la_zi", label: "La zi" },
      { value: "intarziat", label: "Cu întârziere" },
      { value: "incomplet", label: "Incomplet" },
      { value: "necunoscut", label: "Necunoscut" },
    ],
  },
  {
    key: "apartinator_prezent",
    label: "Aparținător prezent la consultație",
    type: "text",
    required: false,
    aiInstructions: "Cine a însoțit copilul și în ce calitate.",
  },
];

// ---------------------------------------------------------------------------
// 8 · Obstetrică-ginecologie
// ---------------------------------------------------------------------------
const OBGYN: FormField[] = [
  {
    key: "istoric_menstrual",
    label: "Istoric menstrual",
    type: "textarea",
    required: false,
    aiInstructions: "Ciclu, durată, flux, regularitate — doar ce este menționat.",
  },
  {
    key: "formula_obstetricala",
    label: "Formulă obstetricală (G/P)",
    type: "text",
    required: false,
    aiInstructions: "Numărul de sarcini și nașteri, așa cum este consemnat.",
  },
  { key: "ultima_menstruatie", label: "Ultima menstruație", type: "date", required: false },
  {
    key: "status_sarcina",
    label: "Status sarcină",
    type: "select",
    required: false,
    options: [
      { value: "negravida", label: "Negravidă" },
      { value: "gravida", label: "Gravidă" },
      { value: "postpartum", label: "Postpartum" },
      { value: "neprecizat", label: "Neprecizat" },
    ],
  },
  {
    key: "varsta_gestationala",
    label: "Vârstă gestațională (așa cum e consemnată)",
    type: "text",
    required: false,
    aiInstructions: "Săptămâni și zile, dacă sunt menționate. Nu calcula din UM.",
  },
  {
    key: "ecografie",
    label: "Ecografie — descriere",
    type: "textarea",
    required: false,
    aiInstructions: "Constatările ecografice descrise. Nu interpreta.",
  },
  {
    key: "screening_citologic_data",
    label: "Data ultimului screening citologic",
    type: "date",
    required: false,
  },
];

// ---------------------------------------------------------------------------
// 9 · Neurologie
// ---------------------------------------------------------------------------
const NEUROLOGY: FormField[] = [
  {
    key: "nervi_cranieni",
    label: "Nervi cranieni",
    type: "textarea",
    required: false,
    aiInstructions: "Constatările pe nervii cranieni examinați. Nu completa ce nu s-a examinat.",
  },
  {
    key: "motor_senzitiv",
    label: "Examen motor și senzitiv",
    type: "textarea",
    required: false,
    aiInstructions: "Forță segmentară, tonus, sensibilitate — așa cum sunt descrise.",
  },
  {
    key: "reflexe",
    label: "Reflexe",
    type: "textarea",
    required: false,
    aiInstructions: "Reflexele osteotendinoase și patologice menționate.",
  },
  { key: "coordonare", label: "Coordonare", type: "textarea", required: false },
  { key: "mers", label: "Mers și echilibru", type: "textarea", required: false },
  {
    // Recorded, not computed — the physician states the screen's result.
    key: "screening_cognitiv",
    label: "Screening cognitiv (rezultat consemnat)",
    type: "textarea",
    required: false,
    aiInstructions:
      "Testul folosit și scorul spus de medic. Nu calcula și nu interpreta scoruri.",
  },
  {
    key: "jurnal_crize",
    label: "Jurnal de crize",
    type: "textarea",
    required: false,
    aiInstructions:
      "Frecvența, tipul și contextul crizelor relatate de pacient de la ultima vizită.",
  },
];

// ---------------------------------------------------------------------------
// 10 · Psihiatrie
// ---------------------------------------------------------------------------
const PSYCHIATRY: FormField[] = [
  {
    key: "examen_psihic",
    label: "Examen psihic",
    type: "textarea",
    required: false,
    aiInstructions:
      "Aspect, contact, dispoziție, gândire, percepție, cogniție, insight — doar ce este descris.",
  },
  {
    // 🔴 §8.3 asks for this to be "escalation-typed", and as of W7 it is.
    //
    // W6 shipped it deliberately UNTAGGED, because the routing did not exist
    // and tagging it would have re-made the promise W0 removed. W7 built the
    // routing (features/forms/red-flags.ts → server/escalate.ts → a clinically
    // scoped physician task), so the tag is now backed by code.
    //
    // Note what the tag does NOT change: this template is a CLINICAL NOTE,
    // rendered on the cabinet surface, where the registry's red_flag policy is
    // a plain marked input — a physician recording a finding is not escalating
    // it to themselves. The escalation fires when a red-flag field is answered
    // by a PATIENT (intake, portal, kiosk). The tag is here so a practice that
    // forks this template into a patient-facing follow-up inherits the
    // behaviour rather than having to remember to add it.
    key: "evaluare_risc",
    safetyType: "red_flag",
    label: "Evaluare de risc — constatări consemnate",
    type: "multiselect",
    required: false,
    options: [
      { value: "fara_risc_identificat", label: "Fără risc identificat la această evaluare" },
      { value: "ideatie_autolitica", label: "Ideație autolitică relatată" },
      { value: "plan_autolitic", label: "Plan autolitic relatat" },
      { value: "istoric_tentative", label: "Istoric de tentative" },
      { value: "risc_heteroagresiv", label: "Risc heteroagresiv relatat" },
      { value: "autoneglijare", label: "Autoneglijare" },
      { value: "consum_substante", label: "Consum de substanțe" },
    ],
  },
  {
    key: "conduita_risc",
    label: "Conduita adoptată față de risc",
    type: "textarea",
    required: false,
    // The honest replacement for automatic escalation: the physician records
    // what THEY did. A note that says what was decided is a real safeguard;
    // a flag nobody routes is not.
    aiInstructions:
      "Ce a decis medicul în urma evaluării de risc: monitorizare, implicarea familiei, trimitere, internare.",
  },
  {
    key: "psihotrope_curente",
    label: "Psihotrope curente",
    type: "textarea",
    required: false,
    safetyType: "medication",
    aiInstructions:
      "Fiecare psihotrop pe linie separată: denumire, doză, frecvență, durată.",
  },
  {
    key: "context_psihosocial",
    label: "Context psihosocial",
    type: "textarea",
    required: false,
    aiInstructions: "Locuință, ocupație, sprijin, evenimente de viață — dacă sunt discutate.",
  },
  {
    key: "functionare",
    label: "Funcționare",
    type: "textarea",
    required: false,
    aiInstructions: "Autonomie, activități zilnice, muncă, relații — așa cum sunt descrise.",
  },
];

// ---------------------------------------------------------------------------
// The registry
// ---------------------------------------------------------------------------

const BLOCKS: { specialty: string; name: string; examination: FormField[] }[] = [
  { specialty: "medicina_familie", name: "Notă consultație medicină de familie", examination: FAMILY_MEDICINE },
  { specialty: "cardiologie", name: "Notă consultație cardiologie — structură generală", examination: CARDIOLOGY },
  { specialty: "diabet", name: "Notă consultație diabet și boli metabolice", examination: DIABETES },
  { specialty: "medicina_interna", name: "Notă consultație medicină internă", examination: INTERNAL_MEDICINE },
  { specialty: "endocrinologie", name: "Notă consultație endocrinologie", examination: ENDOCRINOLOGY },
  { specialty: "dermatovenerologie", name: "Notă consultație dermatovenerologie", examination: DERMATOLOGY },
  { specialty: "pediatrie", name: "Notă consultație pediatrie", examination: PAEDIATRICS },
  { specialty: "obstetrica_ginecologie", name: "Notă consultație obstetrică-ginecologie", examination: OBGYN },
  { specialty: "neurologie", name: "Notă consultație neurologie", examination: NEUROLOGY },
  { specialty: "psihiatrie", name: "Notă consultație psihiatrie", examination: PSYCHIATRY },
];

/** Starter key for a specialty's clinical note — `cardiologie_clinical_note`. */
export function specialtyStarterKey(specialty: string): string {
  return `${specialty}_clinical_note`;
}

/**
 * The ten §8.3 specialty notes plus the generic spine, keyed for the starter
 * registry. Every one is the SAME spine with a different examination block.
 */
export const SPECIALTY_STARTERS: Record<string, Starter> = {
  ...Object.fromEntries(
    BLOCKS.map((b) => [specialtyStarterKey(b.specialty), composeClinicalNote(b)]),
  ),
  // §8.3 :934 — "All other specialties start from the generic clinical
  // template and are shaped by the physician in the form builder." It carries
  // no `specialty`, which is what makes it the fallback for all 60 others.
  generic_clinical_note: composeClinicalNote({
    specialty: "",
    name: "Notă consultație (generic)",
    examination: GENERIC_EXAMINATION,
  }),
};

/** The specialty codes §8.3 names, in its order. */
export const PRIORITY_SPECIALTIES = BLOCKS.map((b) => b.specialty);
