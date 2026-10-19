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
        // Catalogue-bound (W2). This was a free-text textarea with NO safety
        // type at all — while the medication question directly above it had
        // one — which is how the audit found declared allergies stored as an
        // arbitrary string in an arbitrary jsonb key, reachable by nothing
        // (finding X-2). It now stores codes from the `allergen` terminology,
        // with the §4.4 free-text hatch for anything the list lacks.
        type: "multiselect",
        safetyType: "allergy",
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
