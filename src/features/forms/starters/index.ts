import {
  cardiologyClinicalNote,
  cardiologyFollowup,
} from "@/features/forms/starters/cardiology";
import {
  consentAudioRecording,
  consentGdprContact,
  consentGdprHealthData,
} from "@/features/forms/starters/consents-ro";
import { medicalLetterAnexa43 } from "@/features/forms/starters/documents-ro";
import { SPECIALTY_STARTERS } from "@/features/forms/starters/specialties";
import { insuredCategoryOptions } from "@/features/forms/cnas-insured-categories";
import type { Starter } from "@/features/forms/starters/types";

export type { Starter };

// Starter template registry (TASK-024, FR-005). createFromStarter resolves
// keys here. Cardiology first (pilot practice); the generic intake covers
// any specialty; the consent set carries vetted RO legal cores (legalCore
// markers — the builder warns before altering them).
// The standard pre-consultation questionnaire (docs/plans/formulare-pacient-
// e2e.md, Pas 3b): everything the Fișa pacientului holds that the patient can
// tell us — identity, insurance (CNAS categories), allergies, history,
// treatment. Every record-bound answer lands as a DECLARATION or a PROPOSED
// change the cabinet confirms (§10.3), never as confirmed record by itself.
// The keys of the original questions are kept, so earlier answers still read.
const COUNTIES: [string, string][] = [
  ["AB", "Alba"], ["AR", "Arad"], ["AG", "Argeș"], ["BC", "Bacău"], ["BH", "Bihor"],
  ["BN", "Bistrița-Năsăud"], ["BT", "Botoșani"], ["BR", "Brăila"], ["BV", "Brașov"],
  ["B", "București"], ["BZ", "Buzău"], ["CL", "Călărași"], ["CS", "Caraș-Severin"],
  ["CJ", "Cluj"], ["CT", "Constanța"], ["CV", "Covasna"], ["DB", "Dâmbovița"],
  ["DJ", "Dolj"], ["GL", "Galați"], ["GR", "Giurgiu"], ["GJ", "Gorj"], ["HR", "Harghita"],
  ["HD", "Hunedoara"], ["IL", "Ialomița"], ["IS", "Iași"], ["IF", "Ilfov"],
  ["MM", "Maramureș"], ["MH", "Mehedinți"], ["MS", "Mureș"], ["NT", "Neamț"], ["OT", "Olt"],
  ["PH", "Prahova"], ["SJ", "Sălaj"], ["SM", "Satu Mare"], ["SB", "Sibiu"], ["SV", "Suceava"],
  ["TR", "Teleorman"], ["TM", "Timiș"], ["TL", "Tulcea"], ["VL", "Vâlcea"], ["VS", "Vaslui"],
  ["VN", "Vrancea"],
];
const YES_NO = [
  { value: "da", label: "Da" },
  { value: "nu", label: "Nu" },
];
const ifInsured = { key: "asigurat", equals: ["da"] };

const genericIntake: Starter = {
  kind: "previsit_intake",
  name: "Chestionar de pre-consultație",
  schema: {
    title: "Chestionar de pre-consultație",
    locale: "ro",
    fields: [
      { key: "sectiune_vizita", label: "Motivul vizitei", type: "section", required: false },
      {
        key: "motivul_vizitei",
        label: "Care este motivul vizitei?",
        type: "textarea",
        required: true,
        aiInstructions: "Rezumatul pacientului despre simptome și motivul programării.",
      },
      { key: "debut_simptome", label: "De când au început simptomele?", type: "text", required: false },
      {
        key: "durere",
        label: "Cât de intensă este durerea acum? (1 = deloc, 10 = foarte puternică)",
        type: "scale",
        required: false,
        options: Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) })),
      },

      { key: "sectiune_identificare", label: "Date de identificare", type: "section", required: false },
      {
        key: "sex",
        label: "Sex",
        type: "select",
        required: true,
        recordTarget: "identity.sex",
        options: [
          { value: "F", label: "Feminin" },
          { value: "M", label: "Masculin" },
        ],
      },
      {
        key: "cetatenie",
        label: "Cetățenie",
        type: "select",
        required: true,
        recordTarget: "identity.citizenship",
        options: [
          { value: "Română", label: "Română" },
          { value: "Republica Moldova", label: "Republica Moldova" },
          { value: "Alt stat UE / SEE / Elveția", label: "Alt stat UE / SEE / Elveția" },
          { value: "Alt stat", label: "Alt stat" },
        ],
      },
      {
        key: "act_tip",
        label: "Act de identitate",
        type: "select",
        required: true,
        recordTarget: "identity.id_doc_type",
        options: [
          { value: "CI", label: "Carte de identitate" },
          { value: "passport", label: "Pașaport" },
          { value: "other", label: "Alt document" },
        ],
      },
      {
        key: "act_serie_numar",
        label: "Seria și numărul actului",
        type: "text",
        required: true,
        recordTarget: "identity.id_doc_number",
      },
      {
        key: "adresa_strada",
        label: "Adresa: strada, numărul, blocul, apartamentul",
        type: "text",
        required: true,
        recordTarget: "identity.address_line",
      },
      { key: "adresa_localitate", label: "Localitatea", type: "text", required: true, recordTarget: "identity.address_city" },
      {
        key: "adresa_judet",
        label: "Județul",
        type: "select",
        required: true,
        recordTarget: "identity.address_county",
        options: COUNTIES.map(([, name]) => ({ value: name, label: name })),
      },
      {
        key: "medic_familie",
        label: "Medicul de familie (nume, localitate)",
        type: "text",
        required: false,
        recordTarget: "identity.family_doctor",
      },

      { key: "sectiune_asigurare", label: "Asigurare de sănătate", type: "section", required: false },
      {
        key: "asigurat",
        label: "Sunteți asigurat la Casa de Asigurări de Sănătate?",
        type: "select",
        required: true,
        recordTarget: "insurance.insured",
        options: YES_NO,
      },
      {
        key: "casa_asigurari",
        label: "Casa de asigurări",
        type: "select",
        required: false,
        recordTarget: "insurance.house_code",
        showWhen: ifInsured,
        options: [
          ...COUNTIES.map(([code, name]) => ({
            value: code === "B" ? "CASMB" : code,
            label: code === "B" ? "CAS a Municipiului București" : `CAS ${name}`,
          })),
          { value: "CASAOPSNAJ", label: "CASAOPSNAJ (apărare, ordine publică, justiție)" },
        ],
      },
      {
        key: "categorie_asigurat",
        label: "Categoria de asigurat",
        type: "select",
        required: true,
        recordTarget: "insurance.category",
        showWhen: ifInsured,
        options: insuredCategoryOptions(),
      },
      {
        key: "asigurat_de_la",
        label: "Asigurat de la data",
        type: "date",
        required: false,
        recordTarget: "insurance.valid_from",
        showWhen: ifInsured,
      },
      {
        key: "asigurat_pana_la",
        label: "Asigurat până la data (valabilitate)",
        type: "date",
        required: true,
        recordTarget: "insurance.valid_to",
        showWhen: ifInsured,
      },
      {
        key: "scutire_coplata",
        label: "Sunteți scutit de coplată? Dacă da, pe ce bază?",
        type: "text",
        required: false,
        recordTarget: "insurance.exemption_basis",
        showWhen: ifInsured,
      },

      { key: "sectiune_alergii", label: "Alergii", type: "section", required: false },
      {
        key: "are_alergii",
        label: "Aveți alergii cunoscute (medicamente, alimente, altele)?",
        type: "select",
        required: true,
        options: [...YES_NO, { value: "nu_stiu", label: "Nu știu" }],
      },
      {
        key: "alergii",
        label: "Ce alergii aveți?",
        // Catalogue-bound (W2): codes from the `allergen` terminology, with the
        // §4.4 free-text hatch — a declared allergy reaches prescribing.
        type: "multiselect",
        safetyType: "allergy",
        required: true,
        showWhen: { key: "are_alergii", equals: ["da"] },
      },

      { key: "sectiune_antecedente", label: "Antecedente", type: "section", required: false },
      {
        key: "antecedente_personale",
        label: "Boli de care suferiți sau ați suferit",
        type: "multiselect",
        required: false,
        recordTarget: "history.personal_pathological",
      },
      {
        key: "antecedente_familie",
        label: "Boli în familie (părinți, frați, bunici)",
        type: "multiselect",
        required: false,
        recordTarget: "history.family",
      },
      {
        key: "interventii_chirurgicale",
        label: "Operații sau intervenții chirurgicale (câte una pe rând, cu anul)",
        type: "textarea",
        required: false,
        recordTarget: "history.surgical",
      },
      {
        key: "factori_risc",
        label: "Fumat, alcool și alți factori de risc",
        type: "multiselect",
        required: false,
        recordTarget: "history.risk_factor",
      },
      {
        key: "imunizari",
        label: "Vaccinări",
        type: "multiselect",
        required: false,
        recordTarget: "history.immunisation",
      },
      {
        key: "antecedente_fiziologice",
        label: "Sarcini, nașteri, menopauză (dacă este cazul)",
        type: "textarea",
        required: false,
        recordTarget: "history.personal_physiological",
      },

      { key: "sectiune_tratament", label: "Tratament", type: "section", required: false },
      {
        key: "tratament_actual",
        label: "Ce medicamente luați în prezent? (câte unul pe rând, cu doza)",
        type: "textarea",
        required: false,
        safetyType: "medication",
      },
      {
        key: "suplimente",
        label: "Suplimente sau vitamine (câte unul pe rând)",
        type: "textarea",
        required: false,
        recordTarget: "supplement",
      },
    ],
  },
};

export const STARTERS: Record<string, Starter> = {
  // W6: the ten §8.3 specialty notes plus the generic spine, all composed from
  // ONE spine definition (starters/spine.ts). Spread first so a hand-written
  // entry below could deliberately override one — nothing does today.
  ...SPECIALTY_STARTERS,
  // The pilot practice's cardiology note, derived from THEIR paper forms
  // (docs/product-vision.md). It is deliberately NOT replaced by the composed
  // `cardiologie_clinical_note`: it is in use, it carries fields §8.3 does not
  // name (`semne_de_alarma`, `recomandari`, `data_control`), and quietly
  // swapping a practice's working template for a general one is the kind of
  // change the audit's "prefer extension over replacement" rule exists to stop.
  // Both are offered; their names distinguish them.
  cardiology_clinical_note: cardiologyClinicalNote,
  cardiology_followup: cardiologyFollowup,
  intake_generic: genericIntake,
  consent_gdpr_contact: consentGdprContact,
  consent_gdpr_health_data: consentGdprHealthData,
  consent_audio_recording: consentAudioRecording,
  // Medical documents as forms (0080).
  doc_medical_letter: medicalLetterAnexa43,
};
