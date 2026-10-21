import type { T } from "./types";

// Public mirror of docs/compliance/dpa-register.md. A new vendor goes in
// both places (the register's review triggers apply). Locations and transfer
// safeguards must match each vendor's signed DPA. Claim "zero retention"
// for Anthropic/ElevenLabs here only once it is verified on the live accounts.

export type Subprocessor = { name: string; purpose: T; location: T };

const EU: T = { ro: "UE", en: "EU" };
const US_SCC: T = {
  ro: "SUA — clauze contractuale standard / EU-US Data Privacy Framework",
  en: "US — standard contractual clauses / EU-US Data Privacy Framework",
};

export const SUBPROCESSORS: Subprocessor[] = [
  {
    name: "Supabase",
    purpose: { ro: "Baza de date și stocarea fișierelor (inclusiv înregistrările audio)", en: "Database and file storage (including audio recordings)" },
    location: EU,
  },
  {
    name: "Vercel",
    purpose: { ro: "Găzduirea aplicației și a site-ului", en: "Hosting of the application and website" },
    location: { ro: "UE (procesare) — companie SUA, clauze contractuale standard", en: "EU (processing) — US company, standard contractual clauses" },
  },
  {
    name: "Clerk",
    purpose: { ro: "Autentificare și gestionarea conturilor", en: "Authentication and account management" },
    location: US_SCC,
  },
  {
    name: "Anthropic",
    purpose: { ro: "Model de limbaj (structurarea notelor, rezumate, asistentul)", en: "Language model (note structuring, summaries, the assistant)" },
    location: US_SCC,
  },
  {
    name: "Twilio",
    purpose: { ro: "Mesaje WhatsApp și apeluri telefonice", en: "WhatsApp messages and phone calls" },
    location: US_SCC,
  },
  {
    name: "ElevenLabs",
    purpose: { ro: "Transcrierea audio a consultațiilor și apelurilor; vocea recepției și a asistentului", en: "Speech-to-text for consultations and calls; the reception and assistant voice" },
    location: US_SCC,
  },
  {
    name: "Inngest",
    purpose: { ro: "Orchestrarea sarcinilor automate (doar identificatori, fără date medicale)", en: "Background job orchestration (identifiers only, no health data)" },
    location: US_SCC,
  },
  {
    name: "Stripe",
    purpose: { ro: "Plata abonamentului (doar datele cabinetului, nu ale pacienților)", en: "Subscription billing (practice data only, never patient data)" },
    location: { ro: "Irlanda (Stripe Payments Europe)", en: "Ireland (Stripe Payments Europe)" },
  },
  {
    name: "PostHog",
    purpose: { ro: "Statistici de utilizare a produsului (doar identificatori și contoare)", en: "Product usage statistics (identifiers and counts only)" },
    location: EU,
  },
  {
    name: "Sentry",
    purpose: { ro: "Raportarea erorilor tehnice (fără date medicale)", en: "Error reporting (no health data)" },
    location: US_SCC,
  },
  {
    name: "Resend",
    purpose: { ro: "Trimiterea e-mailurilor", en: "Sending e-mail" },
    location: US_SCC,
  },
];
