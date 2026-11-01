// The tabs of the pages that take ?tab= (src/lib/url-tab.ts), in display
// order, with their labels. The pages draw their tab strips from these and
// the assistant's screen registry builds links to them, so a renamed tab
// cannot leave a dead link behind.

export const ACCOUNT_TABS = {
  "date-organizatie": "Date organizație",
  membri: "Membri",
  preturi: "Prețuri",
  receptie: "Recepție",
  facturi: "Facturi",
  cnas: "CNAS și semnătură",
} as const;

// Organizație › Recepție, on subtabs (7.8), in the `sectiune` param:
// /account?tab=receptie&sectiune=voce.
export const RECEPTION_TABS = {
  stare: "Stare",
  numar: "Număr",
  voce: "Voce",
  "cuvinte-cheie": "Cuvinte-cheie",
  formulare: "Trimitere formulare",
  mutari: "Mutări și anulări",
  tablete: "Tablete",
} as const;

export const PROFILE_TABS = {
  "date-personale": "Date personale",
  preferinte: "Preferințe",
  notificari: "Notificări",
  asistent: "Asistent AI",
  cont: "Contul meu",
} as const;

// Clinical first, paperwork last: Consimțăminte is administrative and sits at
// the end, so opening a record lands on what a clinician actually came for.
export const PATIENT_TABS = {
  fisa: "Fișa medicală",
  analize: "Analize",
  tratamente: "Tratamente",
  vizite: "Istoric vizite",
  documente: "Documente",
  // The tabs of a viewer without a clinical role (spec #1, D19).
  identitate: "Date de identitate",
  programari: "Programări",
  consimtaminte: "Formulare și consimțăminte",
} as const;

export const REPORT_TABS = {
  operational: "Operațional",
  clinic: "Clinic",
  financiar: "Financiar",
  export: "Export",
} as const;

export const tabKeys = <T extends Record<string, string>>(tabs: T) => Object.keys(tabs) as (keyof T & string)[];
