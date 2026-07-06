import type { FormKind } from "@/features/forms/guard";
import type { FormSchema } from "@/features/forms/schema";

// Starter template registry (FR-005). createFromStarter resolves keys here;
// each starter lands as a DRAFT the practice reviews and publishes — never
// auto-published. TASK-024 seeds the real specialty library (cardiology
// clinical note, follow-up set, vetted RO consent templates); the generic
// intake below proves the path end to end.
export type Starter = {
  kind: FormKind;
  name: string;
  schema: FormSchema;
};

export const STARTERS: Record<string, Starter> = {
  intake_generic: {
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
  },
};
