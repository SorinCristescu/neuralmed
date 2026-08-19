import type { Starter } from "@/features/forms/starters/types";

// Cardiology starter set (TASK-024, FR-005) — derived from the pilot
// practice's paper forms. Land as DRAFTS: the physician reviews, adapts,
// publishes. Cardiology first because the pilot practice is a cardiology
// cabinet (docs/product-vision.md).

export const cardiologyClinicalNote: Starter = {
  kind: "clinical_note",
  name: "Notă consultație cardiologie",
  specialty: "cardiologie",
  schema: {
    title: "Notă consultație cardiologie",
    locale: "ro",
    fields: [
      { key: "anamneza", label: "Anamneză", type: "section", required: false },
      {
        key: "motivul_prezentarii",
        label: "Motivul prezentării",
        type: "textarea",
        required: true,
        aiInstructions: "Simptomele și motivul vizitei, așa cum le descrie pacientul.",
      },
      {
        key: "istoric_cardiovascular",
        label: "Istoric cardiovascular",
        type: "textarea",
        required: false,
        aiInstructions: "Doar antecedente menționate explicit (HTA, IMA, intervenții).",
      },
      {
        key: "factori_de_risc",
        label: "Factori de risc",
        type: "multiselect",
        required: false,
        options: [
          { value: "fumat", label: "Fumat" },
          { value: "hta", label: "Hipertensiune" },
          { value: "diabet", label: "Diabet zaharat" },
          { value: "dislipidemie", label: "Dislipidemie" },
          { value: "obezitate", label: "Obezitate" },
          { value: "istoric_familial", label: "Istoric familial" },
        ],
      },
      { key: "examen_clinic", label: "Examen clinic", type: "section", required: false },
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
        key: "sufluri",
        label: "Sufluri cardiace",
        type: "textarea",
        required: false,
      },
      {
        key: "semne_de_alarma",
        label: "Semne de alarmă prezente",
        type: "checkbox",
        required: false,
        // No `safetyType: "red_flag"` (audit W0-1): the tag promised an
        // escalation to the physician that the runtime never implemented, and
        // this starter shipped it to every practice adopting the template.
        // The field itself is a legitimate checkbox and stays; re-tag it in W7.
        aiInstructions:
          "Bifează doar la mențiuni explicite de durere toracică acută, sincopă, dispnee severă.",
      },
      { key: "concluzii", label: "Concluzii", type: "section", required: false },
      {
        key: "diagnostic",
        label: "Diagnostic",
        type: "text",
        required: true,
        safetyType: "icd10",
        aiInstructions: "Propune termeni de căutare pentru nomenclator, nu coduri.",
      },
      {
        key: "tratament",
        label: "Tratament recomandat",
        type: "textarea",
        required: false,
        safetyType: "medication",
      },
      {
        key: "recomandari",
        label: "Recomandări și regim",
        type: "textarea",
        required: false,
      },
      {
        key: "data_control",
        label: "Data următorului control",
        type: "date",
        required: false,
      },
    ],
  },
};

export const cardiologyFollowup: Starter = {
  kind: "followup",
  name: "Follow-up cardiologie (set întrebări)",
  specialty: "cardiologie",
  schema: {
    title: "Cum vă simțiți după consultație?",
    locale: "ro",
    fields: [
      {
        key: "stare_generala",
        label: "Cum apreciați starea dumneavoastră generală?",
        type: "scale",
        required: true,
        options: Array.from({ length: 10 }, (_, i) => ({
          value: String(i + 1),
          label: String(i + 1),
        })),
      },
      {
        key: "simptome_persistente",
        label: "Mai aveți simptomele pentru care ați venit la consultație?",
        type: "select",
        required: true,
        options: [
          { value: "disparute", label: "Au dispărut" },
          { value: "ameliorate", label: "S-au ameliorat" },
          { value: "neschimbate", label: "Sunt neschimbate" },
          { value: "agravate", label: "S-au agravat" },
        ],
      },
      {
        key: "tratament_urmat",
        label: "Ați urmat tratamentul recomandat?",
        type: "select",
        required: true,
        options: [
          { value: "da", label: "Da, integral" },
          { value: "partial", label: "Parțial" },
          { value: "nu", label: "Nu" },
        ],
      },
      {
        key: "efecte_adverse",
        label: "Ați observat efecte neplăcute după medicație?",
        type: "textarea",
        required: false,
      },
      {
        key: "alte_observatii",
        label: "Altceva ce ar trebui să știe medicul?",
        type: "textarea",
        required: false,
      },
    ],
  },
};
