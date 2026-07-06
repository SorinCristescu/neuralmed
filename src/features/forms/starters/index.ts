import {
  cardiologyClinicalNote,
  cardiologyFollowup,
} from "@/features/forms/starters/cardiology";
import {
  consentAudioRecording,
  consentGdprContact,
  consentGdprHealthData,
} from "@/features/forms/starters/consents-ro";
import type { Starter } from "@/features/forms/starters/types";

export type { Starter };

// Starter template registry (TASK-024, FR-005). createFromStarter resolves
// keys here. Cardiology first (pilot practice); the generic intake covers
// any specialty; the consent set carries vetted RO legal cores (legalCore
// markers — the builder warns before altering them).
const genericIntake: Starter = {
  kind: "previsit_intake",
  name: "Chestionar pre-consult (generic)",
  schema: {
    title: "Chestionar înainte de consultație",
    locale: "ro",
    fields: [
      {
        key: "motivul_vizitei",
        label: "Care este motivul vizitei?",
        type: "textarea",
        required: true,
        aiInstructions:
          "Rezumatul pacientului despre simptome și motivul programării.",
      },
      {
        key: "debut_simptome",
        label: "De când au început simptomele?",
        type: "text",
        required: false,
      },
      {
        key: "tratament_actual",
        label: "Ce medicamente luați în prezent?",
        type: "textarea",
        required: false,
        safetyType: "medication",
      },
      {
        key: "alergii",
        label: "Aveți alergii cunoscute (medicamente, alimente)?",
        type: "textarea",
        required: false,
      },
      {
        key: "durere",
        label: "Cât de intensă este durerea acum?",
        type: "scale",
        required: false,
        options: Array.from({ length: 10 }, (_, i) => ({
          value: String(i + 1),
          label: String(i + 1),
        })),
      },
    ],
  },
};

export const STARTERS: Record<string, Starter> = {
  cardiology_clinical_note: cardiologyClinicalNote,
  cardiology_followup: cardiologyFollowup,
  intake_generic: genericIntake,
  consent_gdpr_contact: consentGdprContact,
  consent_gdpr_health_data: consentGdprHealthData,
  consent_audio_recording: consentAudioRecording,
};
