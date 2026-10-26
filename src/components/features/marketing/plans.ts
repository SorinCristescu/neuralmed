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
  includesScribe: boolean;
  includesPhone: boolean;
  short: BiText; // one line for the home page teaser
  ideal: BiText;
  blurb: BiText;
  features: BiText[];
};

// No trial is advertised yet: the 7-day trial with the card at sign-up arrives
// with feat/stripe-onboarding (docs/plans/stripe-onboarding.md). Add it to the
// pricing page when that ships.

export const MARKETING_PLANS: MarketingPlan[] = [
  {
    tier: "starter",
    name: "Starter",
    monthlyEur: 149,
    includesScribe: false,
    includesPhone: false,
    short: { ro: "Platforma cabinetului, fără Scrib AI", en: "The practice platform, without Scrib AI" },
    ideal: { ro: "Cabinetul, fără Scrib AI.", en: "The practice, without Scrib AI." },
    blurb: {
      ro: "Programările, recepția la telefon, fișele și documentele cabinetului.",
      en: "Appointments, phone reception, records and the practice's documents.",
    },
    features: [
      { ro: "Locul medicului titular inclus", en: "Owner-physician seat included" },
      { ro: "Calendar și programări", en: "Calendar and appointments" },
      { ro: "Recepție la telefon, cu remindere pe email", en: "Phone reception, with e-mail reminders" },
      { ro: "Tabletă la recepție, formulare pe link", en: "Reception tablet, form links" },
      { ro: "Fișa pacientului, formulare, documente", en: "Patient record, forms, documents" },
      { ro: "Asistentul virtual al medicului", en: "The physician's virtual assistant" },
    ],
  },
  {
    tier: "professional",
    name: "Professional",
    monthlyEur: 349,
    includesScribe: true,
    includesPhone: false,
    short: { ro: "Plus Scrib AI", en: "Plus Scrib AI" },
    ideal: { ro: "Notele gata înainte de plecare.", en: "Notes done before you leave." },
    blurb: { ro: "Tot din Starter, plus Scrib AI.", en: "Everything in Starter, plus Scrib AI." },
    features: [
      { ro: "Tot din Starter", en: "Everything in Starter" },
      { ro: "Scrib AI: consultația devine schiță de notă", en: "Scrib AI: the visit becomes a draft note" },
      { ro: "Schița, în formularul cabinetului", en: "The draft, in the practice's own form" },
      { ro: "Confirmați fiecare câmp, apoi semnați", en: "Confirm each field, then sign" },
    ],
  },
  {
    tier: "premium",
    name: "Premium",
    monthlyEur: 599,
    includesScribe: true,
    includesPhone: true,
    short: { ro: "Plus recepția AI la telefon", en: "Plus the AI phone line" },
    ideal: { ro: "Pentru cabinetele cu multe apeluri.", en: "For practices with many calls." },
    blurb: {
      ro: "Tot din Professional, plus recepția AI la telefon.",
      en: "Everything in Professional, plus the AI phone line.",
    },
    features: [
      { ro: "Tot din Professional", en: "Everything in Professional" },
      { ro: "Recepția AI la telefon", en: "AI phone reception" },
      { ro: "Redirecționarea apelurilor", en: "Call forwarding" },
      { ro: "Urgențele, direcționate către un om și 112", en: "Emergencies routed to a person and 112" },
    ],
  },
];
