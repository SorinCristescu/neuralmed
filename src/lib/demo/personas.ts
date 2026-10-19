// The four people of every demo cabinet (docs/plans/cabinet-demo.md §Step 4).
// The visitor never acts as themselves inside a demo cabinet: they act as
// one of these, switched from Organizație → Demo or the MOD DEMO banner.

import type { ClinicalRole } from "@/lib/auth/capabilities";

export type DemoPersonaKey = "owner" | "doctor" | "assistant" | "reception";

export type DemoPersona = {
  key: DemoPersonaKey;
  displayName: string;
  role: ClinicalRole;
  isAdmin: boolean;
  specialty: string | null;
  parafa: string | null;
  /** One line shown on the switcher: what this role can do. */
  summary: string;
  /** Short label for the switcher button. */
  label: string;
};

export const DEMO_PERSONAS: readonly DemoPersona[] = [
  {
    key: "owner",
    displayName: "Dr. Andrei Pop",
    role: "physician",
    isAdmin: true,
    specialty: "cardiologie",
    parafa: "D10001",
    label: "Administrator + medic",
    summary:
      "Proprietarul cabinetului: medic cardiolog și administrator. Vede tot ce ține de pacienții lui și configurează cabinetul.",
  },
  {
    key: "doctor",
    displayName: "Dr. Ioana Marin",
    role: "physician",
    isAdmin: false,
    specialty: "medicina_familie",
    parafa: "D10002",
    label: "Medic",
    summary:
      "Medic de familie fără drepturi de administrare. Vede doar pacienții și consultațiile proprii.",
  },
  {
    key: "assistant",
    displayName: "Elena Dobre",
    role: "assistant",
    isAdmin: false,
    specialty: null,
    parafa: null,
    label: "Asistent",
    summary:
      "Asistent medical: programări, pregătirea consultației, fișe. Nu semnează note și nu emite documente.",
  },
  {
    key: "reception",
    displayName: "Maria Ilie",
    role: "receptionist",
    isAdmin: false,
    specialty: null,
    parafa: null,
    label: "Recepție",
    summary:
      "Recepție: calendarul, programările și mesajele. Nu are acces la fișele medicale.",
  },
];

export const DEFAULT_PERSONA: DemoPersonaKey = "owner";

export function personaByKey(key: string | undefined | null): DemoPersona {
  return DEMO_PERSONAS.find((p) => p.key === key) ?? DEMO_PERSONAS[0];
}

/** Fake Clerk ids for persona member rows; never real users. */
export function personaClerkId(practiceId: string, key: DemoPersonaKey): string {
  return `demo_persona_${key}_${practiceId.slice(0, 8)}`;
}

export const DEMO_PERSONA_COOKIE = "nm_demo_persona";

export type DemoPersonaIds = Record<DemoPersonaKey, string>;
