// The five people of every demo cabinet (docs/plans/cabinet-demo.md §Step 4).
// The visitor never acts as themselves inside a demo cabinet: they act as
// one of these, switched from the Demo page.

import type { ClinicalRole } from "@/lib/auth/capabilities";

export type DemoPersonaKey = "owner" | "doctor" | "assistant" | "reception" | "admin";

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
  /** Fictional contact details shown on the persona's Profil page. */
  email: string;
  phone: string;
};

export const DEMO_PERSONAS: readonly DemoPersona[] = [
  {
    key: "owner",
    email: "ana.pop@example.com",
    phone: "+40700000901",
    displayName: "Dr. Ana Pop",
    role: "physician",
    isAdmin: true,
    specialty: "cardiologie",
    parafa: "D10001",
    label: "Administrator + medic",
    summary:
      "Proprietara cabinetului: medic cardiolog și administrator. Vede tot ce ține de pacienții ei și configurează cabinetul.",
  },
  {
    key: "doctor",
    email: "ioana.marin@example.com",
    phone: "+40700000902",
    displayName: "Dr. Ioana Marin",
    role: "physician",
    isAdmin: false,
    specialty: "medicina_familie",
    parafa: "D10002",
    label: "Medic",
    summary:
      "Medic de familie fără drepturi de administrare. Vede doar pacienții și consultațiile proprii; nu are acces la Organizație.",
  },
  {
    key: "assistant",
    email: "elena.dobre@example.com",
    phone: "+40700000903",
    displayName: "Elena Dobre",
    role: "assistant",
    isAdmin: false,
    specialty: null,
    parafa: null,
    label: "Asistent",
    summary:
      "Asistent medical: programări și fișele pacienților. Nu semnează note și nu emite documente.",
  },
  {
    key: "reception",
    email: "maria.ilie@example.com",
    phone: "+40700000904",
    displayName: "Maria Ilie",
    role: "receptionist",
    isAdmin: false,
    specialty: null,
    parafa: null,
    label: "Recepție",
    summary:
      "Recepție: programările pacienților. Nu are acces la fișele medicale.",
  },
  {
    key: "admin",
    email: "laura.stan@example.com",
    phone: "+40700000905",
    displayName: "Laura Stan",
    role: "none",
    isAdmin: true,
    specialty: null,
    parafa: null,
    label: "Administrator",
    summary:
      "Administrator fără rol clinic: proprietara care face și recepția. Programează și configurează cabinetul; nu vede Datele clinice.",
  },
];

export const DEFAULT_PERSONA: DemoPersonaKey = "owner";

/**
 * The sixth way to see the demo (#95): as a Pacient, in the portal. Not a
 * Membru: the portal reads the seeded patient's Cont de pacient
 * (demoPatientClerkId), the cabinet personas stay as they are.
 */
export const DEMO_PATIENT = {
  key: "patient",
  /** Vlad Munteanu: Dr. Ana Pop's patient, with today's Teleconsultație. */
  patientKey: "c01",
  displayName: "Vlad Munteanu",
  email: "munteanu.vlad@example.com",
  label: "Pacient",
  summary:
    "Vlad Munteanu, pacientul Dr. Ana Pop, în portal: programările, teleconsultația de azi, Mesajele cu recepția și fișa lui.",
} as const;

/** What the visitor sees the demo as: a cabinet persona or the Pacient. */
export type DemoVisitorPersona = DemoPersonaKey | typeof DEMO_PATIENT.key;

export function isDemoPatientKey(key: string | undefined | null): boolean {
  return key === DEMO_PATIENT.key;
}

export function personaByKey(key: string | undefined | null): DemoPersona {
  return DEMO_PERSONAS.find((p) => p.key === key) ?? DEMO_PERSONAS[0];
}

/** Fake Clerk ids for persona member rows; never real users. */
export function personaClerkId(practiceId: string, key: DemoPersonaKey): string {
  return `demo_persona_${key}_${practiceId.slice(0, 8)}`;
}

/**
 * The Cont de pacient a demo Pacient writes Mesaje from (#90 on the demo).
 * Not a real Clerk user: the demo never calls Clerk for a patient account.
 */
export function demoPatientClerkId(practiceId: string, patientKey: string): string {
  return `demo_patient_${patientKey}_${practiceId}`;
}

export const DEMO_PERSONA_COOKIE = "nm_demo_persona";
/** The cabinet persona to go back to from the Pacient. */
export const DEMO_PERSONA_BACK_COOKIE = "nm_demo_persona_back";
/** Per-viewer contact phone edits on the persona's Profil page. */
export const DEMO_PHONE_COOKIE = "nm_demo_phones";

/** Persona display name split the way Profil shows it (title kept apart). */
export function splitPersonaName(displayName: string): {
  title: string | null;
  firstName: string;
  lastName: string;
} {
  const m = /^(Dr\.)\s+(.*)$/.exec(displayName.trim());
  const rest = (m ? m[2] : displayName).trim().split(/\s+/);
  return {
    title: m ? m[1] : null,
    firstName: rest.slice(0, -1).join(" ") || rest[0] || "",
    lastName: rest.length > 1 ? rest[rest.length - 1] : "",
  };
}

export type DemoPersonaIds = Record<DemoPersonaKey, string>;

/** Every demo cabinet is shown as "Demo", never as the visitor's real cabinet. */
export const DEMO_CABINET_NAME = "Demo";
