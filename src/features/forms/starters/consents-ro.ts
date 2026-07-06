import type { Starter } from "@/features/forms/starters/types";

// Vetted RO consent templates (TASK-024, FR-005). The checkbox clauses are
// the LEGAL CORE (legalCore: true): reviewed wording aligned with GDPR
// (Reg. UE 2016/679) — layout and extra fields are freely editable, but the
// builder demands an explicit acknowledged warning before these clause
// texts change. Ship with a "reviewed template" notice; each practice
// remains the data operator responsible for its own consent flow.

export const consentGdprContact: Starter = {
  kind: "consent",
  name: "Consimțământ contact (programări și comunicări)",
  schema: {
    title: "Acord de contact — programări și comunicări",
    locale: "ro",
    fields: [
      {
        key: "sectiune_acord_contact",
        label: "Acordul dumneavoastră pentru contact",
        type: "section",
        required: false,
      },
      {
        key: "acord_contact_programari",
        label:
          "Sunt de acord să fiu contactat de cabinet prin telefon, SMS sau WhatsApp pentru programări, confirmări și reamintiri.",
        type: "checkbox",
        required: true,
        legalCore: true,
      },
      {
        key: "acord_contact_followup",
        label:
          "Sunt de acord să primesc întrebări de monitorizare (follow-up) legate de starea mea de sănătate după consultații.",
        type: "checkbox",
        required: false,
        legalCore: true,
      },
      {
        key: "informare_retragere_contact",
        label:
          "Am fost informat(ă) că îmi pot retrage oricând acordul, gratuit, printr-o cerere la cabinet, fără a-mi afecta îngrijirea medicală.",
        type: "checkbox",
        required: true,
        legalCore: true,
      },
    ],
  },
};

export const consentGdprHealthData: Starter = {
  kind: "consent",
  name: "Consimțământ prelucrare date de sănătate (GDPR)",
  schema: {
    title: "Consimțământ privind prelucrarea datelor de sănătate",
    locale: "ro",
    fields: [
      {
        key: "sectiune_prelucrare",
        label: "Prelucrarea datelor dumneavoastră medicale",
        type: "section",
        required: false,
      },
      {
        key: "acord_prelucrare_date",
        label:
          "Consimt la prelucrarea datelor mele medicale de către cabinet, în scopul furnizării serviciilor medicale, conform Regulamentului (UE) 2016/679.",
        type: "checkbox",
        required: true,
        legalCore: true,
      },
      {
        key: "informare_drepturi",
        label:
          "Am fost informat(ă) despre drepturile mele: acces, rectificare, ștergere, restricționare, portabilitate și opoziție, precum și despre datele de contact ale operatorului.",
        type: "checkbox",
        required: true,
        legalCore: true,
      },
      {
        key: "informare_stocare",
        label:
          "Am fost informat(ă) că datele sunt stocate securizat în Uniunea Europeană și păstrate conform obligațiilor legale aplicabile documentației medicale.",
        type: "checkbox",
        required: true,
        legalCore: true,
      },
    ],
  },
};

export const consentAudioRecording: Starter = {
  kind: "consent",
  name: "Consimțământ înregistrare audio a consultației",
  schema: {
    title: "Acord pentru înregistrarea audio a consultației",
    locale: "ro",
    fields: [
      {
        key: "sectiune_inregistrare",
        label: "Înregistrarea audio a consultației",
        type: "section",
        required: false,
      },
      {
        key: "acord_inregistrare_audio",
        label:
          "Sunt de acord ca discuția cu medicul să fie înregistrată audio, exclusiv pentru întocmirea documentației medicale a vizitei.",
        type: "checkbox",
        required: true,
        legalCore: true,
      },
      {
        key: "informare_stergere_audio",
        label:
          "Am fost informat(ă) că înregistrarea se șterge automat după întocmirea notei medicale, iar refuzul nu îmi afectează în niciun fel consultația.",
        type: "checkbox",
        required: true,
        legalCore: true,
      },
      {
        key: "informare_retragere_audio",
        label:
          "Am fost informat(ă) că pot cere oprirea înregistrării în orice moment al consultației.",
        type: "checkbox",
        required: true,
        legalCore: true,
      },
    ],
  },
};
