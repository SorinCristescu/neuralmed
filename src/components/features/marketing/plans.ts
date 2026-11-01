// The plans the marketing site sells. Names, order and monthly prices must
// match billing (`TIER_CONFIG` in src/features/billing/server/stripe.ts);
// tests/unit/marketing-plans.test.ts fails when they drift. Only two features
// are gated by plan in code: the scribe (Professional+) and the phone line
// (Premium). Everything else is in every plan.

import type { Tier } from "@/features/billing/server/stripe";

type BiText = { ro: string; en: string };

export type MarketingPlan = {
  tier: Tier;
  name: string;
  monthlyEur: number;
  annualEur: number; // 2 months free: monthlyEur × 10
  includesScribe: boolean;
  includesPhone: boolean;
  short: BiText; // one line for the home page teaser
  ideal: BiText;
  blurb: BiText;
  features: BiText[];
};

// No trial is advertised yet: the 7-day trial with the card at sign-up arrives
// with feat/stripe-onboarding (docs/plans/stripe-onboarding.md). Add it to the
// pricing page when that ships. Every line below is checked against the code
// in docs/marketing/texte-landing.md.

export const MARKETING_PLANS: MarketingPlan[] = [
  {
    tier: "starter",
    name: "Starter",
    monthlyEur: 149,
    annualEur: 1490,
    includesScribe: false,
    includesPhone: false,
    short: { ro: "Agenda, fișa, formularele și asistentul medicului", en: "The agenda, records, forms and the physician's assistant" },
    ideal: { ro: "Cabinetul, fără Scrib AI.", en: "The practice, without Scrib AI." },
    blurb: {
      ro: "Agenda, fișa pacientului, formularele și asistentul medicului. Aplicația pacienților vine în curând.",
      en: "The agenda, patient records, forms and the physician's assistant. The patient app is coming soon.",
    },
    features: [
      { ro: "Locul medicului titular inclus", en: "Owner-physician seat included" },
      { ro: "Agenda și programările", en: "Agenda and appointments" },
      { ro: "Confirmări și mementouri pe email, cu Confirm / Mut / Anulez", en: "E-mail confirmations and reminders with Confirm / Move / Cancel" },
      { ro: "Aplicația pacientului (în curând)", en: "The patient app (coming soon)" },
      { ro: "Fișa pacientului, formulare, documente", en: "Patient record, forms, documents" },
      { ro: "Tableta din recepție", en: "The reception tablet" },
      { ro: "Asistentul medicului", en: "The physician's assistant" },
    ],
  },
  {
    tier: "professional",
    name: "Professional",
    monthlyEur: 349,
    annualEur: 3490,
    includesScribe: true,
    includesPhone: false,
    short: { ro: "Plus Scrib AI: schița notei după fiecare consultație", en: "Plus Scrib AI: a draft note after every visit" },
    ideal: { ro: "Notele gata înainte de plecare.", en: "Notes done before you leave." },
    blurb: { ro: "Tot din Starter, plus Scrib AI.", en: "Everything in Starter, plus Scrib AI." },
    features: [
      { ro: "Tot din Starter", en: "Everything in Starter" },
      { ro: "Scrib AI: consultația devine schiță de notă", en: "Scrib AI: the visit becomes a draft note" },
      { ro: "Schița, pe formularul cabinetului, cu sursa fiecărui câmp", en: "The draft on the practice's own form, with the source of every field" },
      { ro: "Confirmi câmp cu câmp", en: "You confirm field by field" },
    ],
  },
  {
    tier: "premium",
    name: "Premium",
    monthlyEur: 599,
    annualEur: 5990,
    includesScribe: true,
    includesPhone: true,
    short: { ro: "Plus Recepția AI la telefon, în curând", en: "Plus the AI phone reception, coming soon" },
    ideal: { ro: "Pentru cabinetele cu multe apeluri.", en: "For practices with many calls." },
    blurb: {
      ro: "Tot din Professional, plus Recepția AI la telefon, care vine în curând.",
      en: "Everything in Professional, plus the AI phone reception, coming soon.",
    },
    features: [
      { ro: "Tot din Professional", en: "Everything in Professional" },
      { ro: "Recepția AI la telefon, în română (în curând)", en: "AI phone reception, in Romanian (coming soon)" },
      { ro: "Preia apelurile la care nu răspunde nimeni", en: "Picks up the calls nobody answers" },
      { ro: "Urgențe: mesajul 112 și o sarcină pentru echipă", en: "Emergencies: the 112 message and a task for the team" },
    ],
  },
];
