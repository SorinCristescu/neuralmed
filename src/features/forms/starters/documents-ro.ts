import type { Starter } from "@/features/forms/starters/types";

// Medical documents as forms (0080). Each one follows the official Romanian
// model where there is one; the fields the model makes mandatory are marked
// legalCore, so a practice's copy can add fields but cannot drop them (W8
// fork rules). The header — provider, physician, contract, patient identity,
// date — is NOT in the form: the issue flow fills it from the practice and
// patient record, so it is never retyped and never mistyped.
//
// aiInstructions are what the transcript extraction will be told for each
// field (next step: prefill from the consultation, reviewed field by field).

/**
 * Scrisoare medicală — model in Anexa 43 to Ordin MS/CNAS 1857/441/2023
 * (norms of HG 521/2023, consolidated to Dec 2025). Mandatory for providers
 * with a CAS contract: a letter that does not follow the model cannot be used
 * by the family doctor. Two copies (specialist + family doctor); may be sent
 * by e-mail with an extended/qualified e-signature.
 */
export const medicalLetterAnexa43: Starter = {
  kind: "medical_document",
  name: "Scrisoare medicală (Anexa 43)",
  schema: {
    title: "Scrisoare medicală",
    locale: "ro",
    documentKind: "medical_letter",
    fields: [
      {
        key: "sectiune_consultatie",
        label: "Consultația",
        type: "section",
        required: false,
      },
      {
        key: "nr_inregistrare",
        label: "Nr. F.O. / nr. din Registrul de consultații",
        type: "text",
        required: true,
        legalCore: true,
      },
      {
        key: "motive_prezentare",
        label: "Motivele prezentării",
        type: "textarea",
        required: true,
        legalCore: true,
        aiInstructions:
          "De ce s-a prezentat pacientul: simptomele și motivul consultației, pe scurt.",
      },
      {
        key: "afectiune_oncologica",
        label: "Pacient diagnosticat cu afecțiune oncologică",
        type: "select",
        required: true,
        legalCore: true,
        options: [
          { value: "nu", label: "NU" },
          { value: "da", label: "DA" },
        ],
        aiInstructions:
          "DA numai dacă în consultație se menționează explicit o afecțiune oncologică a pacientului.",
      },
      {
        key: "diagnostic",
        label: "Diagnosticul și codul de diagnostic",
        type: "textarea",
        required: true,
        legalCore: true,
        safetyType: "icd10",
        aiInstructions:
          "Diagnosticele stabilite în consultație, formulate clinic, în ordinea importanței.",
      },
      {
        key: "anamneza",
        label: "Anamneză (inclusiv factori de risc)",
        type: "textarea",
        required: true,
        legalCore: true,
        aiInstructions:
          "Istoricul bolii actuale, antecedente relevante și factorii de risc menționați.",
      },
      {
        key: "sectiune_examen_clinic",
        label: "Examen clinic",
        type: "section",
        required: false,
      },
      {
        key: "examen_clinic_general",
        label: "Examen clinic — general",
        type: "textarea",
        required: true,
        legalCore: true,
        aiInstructions: "Constatările examenului clinic general dictate de medic.",
      },
      {
        key: "examen_clinic_local",
        label: "Examen clinic — local",
        type: "textarea",
        required: false,
        legalCore: true,
        aiInstructions: "Constatările examenului local (aparatul/organul vizat).",
      },
      {
        key: "sectiune_investigatii",
        label: "Investigații",
        type: "section",
        required: false,
      },
      {
        key: "laborator_normale",
        label: "Examene de laborator — cu valori normale",
        type: "textarea",
        required: false,
        legalCore: true,
        aiInstructions: "Analizele cu valori normale menționate în consultație.",
      },
      {
        key: "laborator_patologice",
        label: "Examene de laborator — cu valori patologice",
        type: "textarea",
        required: false,
        legalCore: true,
        aiInstructions: "Analizele cu valori patologice, cu valoarea menționată.",
      },
      {
        key: "paraclinic_ekg",
        label: "Examene paraclinice — EKG",
        type: "textarea",
        required: false,
        legalCore: true,
        aiInstructions: "Rezultatul EKG, dacă s-a efectuat sau discutat.",
      },
      {
        key: "paraclinic_eco",
        label: "Examene paraclinice — ECO",
        type: "textarea",
        required: false,
        legalCore: true,
        aiInstructions: "Rezultatul ecografiei, dacă s-a efectuat sau discutat.",
      },
      {
        key: "paraclinic_rx",
        label: "Examene paraclinice — Rx",
        type: "textarea",
        required: false,
        legalCore: true,
        aiInstructions: "Rezultatul radiografiei, dacă s-a efectuat sau discutat.",
      },
      {
        key: "paraclinic_altele",
        label: "Examene paraclinice — altele",
        type: "textarea",
        required: false,
        legalCore: true,
        aiInstructions: "Alte investigații paraclinice și rezultatele lor.",
      },
      {
        key: "sectiune_tratament",
        label: "Tratament",
        type: "section",
        required: false,
      },
      {
        key: "tratament_efectuat",
        label: "Tratament efectuat",
        type: "textarea",
        required: false,
        legalCore: true,
        aiInstructions: "Tratamentul administrat în timpul consultației sau internării.",
      },
      {
        key: "alte_informatii",
        label: "Alte informații referitoare la starea de sănătate a asiguratului",
        type: "textarea",
        required: false,
        legalCore: true,
      },
      {
        key: "tratament_recomandat",
        label:
          "Tratament recomandat (pentru fiecare medicament: durata pentru care poate continua prescrierea medicul de familie)",
        type: "textarea",
        required: false,
        legalCore: true,
        safetyType: "medication",
        aiInstructions:
          "Medicamentele recomandate cu doză și frecvență; la „durată” trece cât timp poate continua prescrierea medicul de familie, dacă se menționează.",
      },
      {
        key: "indicatie_revenire",
        label: "Indicație de revenire pentru internare",
        type: "select",
        required: true,
        legalCore: true,
        options: [
          { value: "nu", label: "NU" },
          { value: "da", label: "DA" },
        ],
      },
      {
        key: "termen_revenire",
        label: "Termenul de revenire (dacă DA)",
        type: "text",
        required: false,
        legalCore: true,
        aiInstructions: "Când trebuie să revină pacientul pentru internare, dacă se menționează.",
      },
      {
        key: "sectiune_documente",
        label: "Documente eliberate",
        type: "section",
        required: false,
      },
      {
        key: "prescriptie",
        label: "Prescripție medicală",
        type: "select",
        required: true,
        legalCore: true,
        options: [
          { value: "eliberata", label: "S-a eliberat" },
          { value: "nu_necesara", label: "Nu a fost necesară" },
          { value: "nu_s_a_eliberat", label: "Nu s-a eliberat" },
        ],
      },
      {
        key: "prescriptie_serie_numar",
        label: "Prescripție — serie și număr (dacă s-a eliberat)",
        type: "text",
        required: false,
        legalCore: true,
      },
      {
        key: "concediu_medical",
        label: "Concediu medical la externare",
        type: "select",
        required: true,
        legalCore: true,
        options: [
          { value: "eliberat", label: "S-a eliberat" },
          { value: "nu_necesar", label: "Nu a fost necesar" },
          { value: "nu_s_a_eliberat", label: "Nu s-a eliberat" },
        ],
      },
      {
        key: "concediu_serie_numar",
        label: "Concediu medical — serie și număr (dacă s-a eliberat)",
        type: "text",
        required: false,
        legalCore: true,
      },
      {
        key: "ingrijiri_domiciliu",
        label: "Recomandare pentru îngrijiri medicale la domiciliu / paliative la domiciliu",
        type: "select",
        required: true,
        legalCore: true,
        options: [
          { value: "eliberata", label: "S-a eliberat" },
          { value: "nu_necesara", label: "Nu a fost necesară" },
        ],
      },
      {
        key: "dispozitive_medicale",
        label: "Prescripție medicală pentru dispozitive medicale în ambulatoriu",
        type: "select",
        required: true,
        legalCore: true,
        options: [
          { value: "eliberata", label: "S-a eliberat" },
          { value: "nu_necesara", label: "Nu a fost necesară" },
        ],
      },
      {
        key: "cale_transmitere",
        label: "Calea de transmitere",
        type: "select",
        required: true,
        legalCore: true,
        options: [
          { value: "prin_asigurat", label: "Prin asigurat" },
          { value: "posta", label: "Prin poștă" },
          { value: "email", label: "Prin e-mail (semnătură electronică)" },
        ],
      },
    ],
  },
};
