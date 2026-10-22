"use client";

import * as React from "react";

import { ArrowLink, Bi } from "@/components/features/landing/primitives";
import { MotionRoot } from "../motion";
import {
  BODY,
  CAPTION,
  ComparisonTable,
  CTABand,
  FAQ,
  PageHero,
  Section,
  SMALL,
} from "../primitives";

// Pricing: monthly/annual toggle, three tiers (middle featured), enterprise
// strip, full comparison, FAQ. Prices are placeholders until billing plan
// keys are final.

const TIERS = [
  {
    key: "start",
    name: "Start",
    monthly: 149,
    ideal: { ro: "Cabinet individual, un medic.", en: "Solo practice, one doctor." },
    blurb: { ro: "Recepția și Scrib AI, pentru a pleca acasă la timp.", en: "Reception and Scrib AI, to leave on time." },
    features: [
      { ro: "1 medic inclus", en: "1 doctor included" },
      { ro: "Recepție WhatsApp + telefon", en: "WhatsApp + phone reception" },
      { ro: "Scrib AI — 200 consultații/lună", en: "Scrib AI — 200 visits/month" },
      { ro: "Asistent virtual (text)", en: "Virtual assistant (text)" },
      { ro: "Fișa pacientului + documente", en: "Patient record + documents" },
      { ro: "Suport pe email", en: "Email support" },
    ],
    cta: { href: "/sign-up", label: { ro: "Începe gratuit", en: "Start free" } },
  },
  {
    key: "cabinet",
    name: "Cabinet",
    monthly: 349,
    featured: true,
    ideal: { ro: "Cabinete cu 2–5 medici.", en: "Practices with 2–5 doctors." },
    blurb: { ro: "Toată platforma, inclusiv raportarea și recall-ul pacienților cronici.", en: "The whole platform, including reporting and chronic-patient recall." },
    features: [
      { ro: "3 medici incluși (+€49/medic)", en: "3 doctors included (+€49/doctor)" },
      { ro: "Tot din Start", en: "Everything in Start" },
      { ro: "Scrib AI — nelimitat", en: "Scrib AI — unlimited" },
      { ro: "Asistent virtual cu voce", en: "Virtual assistant with voice" },
      { ro: "Raportare CNAS + facturare", en: "CNAS reporting + invoicing" },
      { ro: "Kiosk + formulare pe link", en: "Kiosk + form links" },
    ],
    cta: { href: "/sign-up", label: { ro: "Începe gratuit", en: "Start free" } },
  },
  {
    key: "clinica",
    name: "Clinică",
    monthly: 599,
    ideal: { ro: "Clinici cu mai multe specialități.", en: "Multi-specialty clinics." },
    blurb: { ro: "Mai mulți medici, mai multe numere, roluri de recepție și manager.", en: "More doctors, more numbers, reception and manager roles." },
    features: [
      { ro: "8 medici incluși (+€39/medic)", en: "8 doctors included (+€39/doctor)" },
      { ro: "Tot din Cabinet", en: "Everything in Cabinet" },
      { ro: "Numere de telefon multiple", en: "Multiple phone numbers" },
      { ro: "Roluri: recepție, manager, medic", en: "Roles: reception, manager, doctor" },
      { ro: "Audit și export de date", en: "Audit and data export" },
      { ro: "Suport prioritar + onboarding", en: "Priority support + onboarding" },
    ],
    cta: { href: "/contact#demo", label: { ro: "Vorbește cu noi", en: "Talk to us" } },
  },
];

const ANNUAL_DISCOUNT = 0.2;

function PriceCard({
  tier,
  annual,
}: {
  tier: (typeof TIERS)[number];
  annual: boolean;
}) {
  const price = annual ? Math.round(tier.monthly * (1 - ANNUAL_DISCOUNT)) : tier.monthly;
  return (
    <div
      data-rv
      className={`relative flex flex-col bg-(--lp-surface) p-8 ${
        tier.featured ? "border-2 border-(--lp-primary)" : "border border-(--lp-hairline)"
      }`}
    >
      {tier.featured && (
        <span className="absolute -top-3 left-8 bg-(--lp-primary) px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-white">
          <Bi ro="Cel mai ales" en="Most popular" />
        </span>
      )}
      <div className={CAPTION}>{tier.name}</div>
      <div className="mt-3 font-sans text-5xl font-semibold tracking-[-0.02em] text-(--lp-ink)">
        €{price}
        <span className="text-base font-normal text-(--lp-faint)">
          <Bi ro=" /lună" en=" /mo" />
        </span>
      </div>
      <p className={`${SMALL} mt-1 text-(--lp-muted)`}>
        {annual ? (
          <Bi ro="facturat anual" en="billed annually" />
        ) : (
          <Bi ro="facturat lunar, fără contract" en="billed monthly, no contract" />
        )}
      </p>
      <p className={`${SMALL} mt-5 font-semibold text-(--lp-ink)`}>
        <Bi {...tier.ideal} />
      </p>
      <p className={`${SMALL} mt-1 mb-6 text-(--lp-soft)`}>
        <Bi {...tier.blurb} />
      </p>
      <ul className="mb-8 grid gap-2.5 font-mono text-[13px] text-(--lp-ink)">
        {tier.features.map((f, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <span className="mt-1.5 h-2 w-2 shrink-0 bg-(--lp-primary)" />
            <Bi {...f} />
          </li>
        ))}
      </ul>
      <ArrowLink href={tier.cta.href} variant={tier.featured ? "primary" : "ghost"} block className="mt-auto h-12">
        <Bi {...tier.cta.label} />
      </ArrowLink>
    </div>
  );
}

export function PricingPage() {
  const [annual, setAnnual] = React.useState(true);
  return (
    <MotionRoot>
      <PageHero
        center
        chip={{ number: "01", ro: "Prețuri", en: "Pricing" }}
        title={{ ro: "Mai puțin decât o zi de recepție pe lună.", en: "Less than one day of front-desk pay per month." }}
        lead={{
          ro: "Un preț pe cabinet, transparent, fără costuri ascunse. 7 zile gratuit, pe orice plan.",
          en: "One price per practice, transparent, no hidden costs. 7 days free, on any plan.",
        }}
        ctas={
          <div className="flex items-center gap-3 border border-(--lp-line) p-1 font-mono text-xs uppercase tracking-[0.04em]">
            {[
              { v: false, ro: "Lunar", en: "Monthly" },
              { v: true, ro: "Anual −20%", en: "Annual −20%" },
            ].map((o) => (
              <button
                key={String(o.v)}
                type="button"
                onClick={() => setAnnual(o.v)}
                aria-pressed={annual === o.v}
                className={`cursor-pointer px-4 py-2 transition-colors ${
                  annual === o.v ? "bg-ink text-white" : "text-(--lp-ink) hover:bg-(--lp-panel)"
                }`}
              >
                <Bi ro={o.ro} en={o.en} />
              </button>
            ))}
          </div>
        }
      />

      <Section className="pt-0">
        <div className="grid gap-6 md:grid-cols-3">
          {TIERS.map((t) => (
            <PriceCard key={t.key} tier={t} annual={annual} />
          ))}
        </div>
        <div
          data-rv
          className="mt-6 flex flex-wrap items-center justify-between gap-6 border border-(--lp-hairline) bg-(--lp-panel) p-7"
        >
          <div>
            <div className={CAPTION}>
              <Bi ro="Rețea / Enterprise" en="Network / Enterprise" />
            </div>
            <p className={`${BODY} mt-2 max-w-150 text-(--lp-ink)`}>
              <Bi
                ro="Mai multe locații, integrare cu sistemul existent, SLA și contract de prelucrare personalizat. Ofertă în 48 de ore."
                en="Multiple sites, integration with your existing system, SLA and a custom data-processing agreement. Quote within 48 hours."
              />
            </p>
          </div>
          <ArrowLink href="/contact#demo" className="h-12 px-6">
            <Bi ro="Contactează-ne" en="Contact us" />
          </ArrowLink>
        </div>
        <p data-rv className={`${CAPTION} mt-6 normal-case`}>
          <Bi
            ro="Prețurile sunt fără TVA. Medicii suplimentari se adaugă oricând, proporțional cu zilele rămase din lună."
            en="Prices exclude VAT. Extra doctors can be added any time, prorated for the remaining days of the month."
          />
        </p>
      </Section>

      <Section
        chip={{ number: "02", ro: "Comparație", en: "Comparison" }}
        title={{ ro: "Ce conține fiecare plan.", en: "What each plan includes." }}
        className="bg-(--lp-panel)"
      >
        <ComparisonTable
          tiers={["Start", "Cabinet", "Clinică"]}
          groups={[
            {
              title: { ro: "Cabinet", en: "Practice" },
              rows: [
                { label: { ro: "Medici incluși", en: "Doctors included" }, cells: [{ ro: "1", en: "1" }, { ro: "3", en: "3" }, { ro: "8", en: "8" }] },
                { label: { ro: "Medic suplimentar", en: "Extra doctor" }, cells: [false, { ro: "€49/lună", en: "€49/mo" }, { ro: "€39/lună", en: "€39/mo" }] },
                { label: { ro: "Roluri recepție / manager", en: "Reception / manager roles" }, cells: [false, true, true] },
                { label: { ro: "Locații multiple", en: "Multiple sites" }, cells: [false, false, true] },
              ],
            },
            {
              title: { ro: "Recepție", en: "Reception" },
              rows: [
                { label: { ro: "WhatsApp + telefon 24/7", en: "WhatsApp + phone 24/7" }, cells: [true, true, true] },
                { label: { ro: "Numere de telefon", en: "Phone numbers" }, cells: [{ ro: "1", en: "1" }, { ro: "1", en: "1" }, { ro: "Multiple", en: "Multiple" }] },
                { label: { ro: "Remindere și follow-up", en: "Reminders and follow-up" }, cells: [true, true, true] },
                { label: { ro: "Recall pacienți cronici", en: "Chronic-patient recall" }, cells: [false, true, true] },
                { label: { ro: "Kiosk + formulare pe link", en: "Kiosk + form links" }, cells: [false, true, true] },
              ],
            },
            {
              title: { ro: "Scrib AI și asistent", en: "Scrib AI and assistant" },
              rows: [
                { label: { ro: "Consultații Scrib / lună", en: "Scrib visits / month" }, cells: [{ ro: "200", en: "200" }, { ro: "Nelimitat", en: "Unlimited" }, { ro: "Nelimitat", en: "Unlimited" }] },
                { label: { ro: "Import documente (analize PDF)", en: "Document import (lab PDFs)" }, cells: [true, true, true] },
                { label: { ro: "Asistent virtual — text", en: "Virtual assistant — text" }, cells: [true, true, true] },
                { label: { ro: "Asistent virtual — voce", en: "Virtual assistant — voice" }, cells: [false, true, true] },
              ],
            },
            {
              title: { ro: "Raportare și date", en: "Reporting and data" },
              rows: [
                { label: { ro: "Raportare CNAS / SIUI", en: "CNAS / SIUI reporting" }, cells: [false, true, true] },
                { label: { ro: "Facturare", en: "Invoicing" }, cells: [false, true, true] },
                { label: { ro: "Audit și export", en: "Audit and export" }, cells: [false, false, true] },
                { label: { ro: "Suport", en: "Support" }, cells: [{ ro: "Email", en: "Email" }, { ro: "Email + chat", en: "Email + chat" }, { ro: "Prioritar", en: "Priority" }] },
              ],
            },
          ]}
        />
      </Section>

      <Section chip={{ number: "03", ro: "Inclus peste tot", en: "Included everywhere" }} title={{ ro: "Toate planurile includ", en: "All plans include" }}>
        <ul className="grid gap-3 font-mono text-[13px] text-(--lp-ink) md:grid-cols-2 lg:grid-cols-4">
          {[
            ["7 zile gratuit, pe orice plan", "7 days free, on any plan"],
            ["Date stocate în UE, criptate", "Data stored in the EU, encrypted"],
            ["Consimțământ GDPR per pacient", "GDPR consent per patient"],
            ["Migrarea pacienților existenți", "Migration of existing patients"],
            ["Română și engleză", "Romanian and English"],
            ["Actualizări incluse", "Updates included"],
            ["Anulare oricând, din cont", "Cancel any time, from your account"],
            ["Fără costuri de instalare", "No setup fees"],
          ].map(([ro, en], i) => (
            <li key={i} data-rv className="flex items-center gap-3 border border-(--lp-hairline) bg-(--lp-surface) px-4 py-3">
              <span className="h-2.5 w-2.5 shrink-0 bg-(--lp-primary)" />
              <Bi ro={ro} en={en} />
            </li>
          ))}
        </ul>
      </Section>

      <Section chip={{ number: "04", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări despre facturare", en: "Billing questions" }} className="bg-(--lp-panel)">
        <FAQ
          items={[
            { q: { ro: "Cum funcționează proba de 7 zile?", en: "How does the 7-day trial work?" }, a: { ro: "Configurezi cabinetul, alegi planul și adaugi cardul. Primele 7 zile nu plătești nimic; plata lunară începe abia după. Poți anula oricând înainte, fără cost.", en: "Set up the practice, pick a plan and add a card. You pay nothing for the first 7 days; the monthly charge starts only after that. Cancel anytime before, at no cost." } },
            { q: { ro: "Prețurile includ TVA?", en: "Do prices include VAT?" }, a: { ro: "Nu. Prețurile afișate sunt fără TVA; factura se emite pe cabinet/clinică, cu TVA aplicat conform legii.", en: "No. Displayed prices exclude VAT; the invoice is issued to the practice/clinic, with VAT applied as required by law." } },
            { q: { ro: "Pot schimba planul mai târziu?", en: "Can I change plans later?" }, a: { ro: "Oricând, din cont. Trecerea la un plan superior e imediată; trecerea la unul inferior intră în vigoare la următoarea factură.", en: "Any time, from your account. Upgrades are immediate; downgrades take effect at the next invoice." } },
            { q: { ro: "Ce se întâmplă cu datele dacă anulez?", en: "What happens to the data if I cancel?" }, a: { ro: "Le exporți în formate standard, apoi le ștergem la cerere sau după 90 de zile. Fără reținere ostatică.", en: "You export them in standard formats, then we delete them on request or after 90 days. No data hostage." } },
            { q: { ro: "Cum se plătește?", en: "How do I pay?" }, a: { ro: "Card sau transfer bancar, cu factură automată. Planurile anuale se pot plăti și prin ordin de plată.", en: "Card or bank transfer, with an automatic invoice. Annual plans can also be paid by purchase order." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Nu ești sigur ce plan ți se potrivește?", en: "Not sure which plan fits?" }}
        lead={{ ro: "Spune-ne câți medici aveți și cum arată o zi la recepție. Îți recomandăm planul în cinci minute.", en: "Tell us how many doctors you have and what a day at the front desk looks like. We recommend a plan in five minutes." }}
        primary={{ href: "/contact#demo", label: { ro: "Vorbește cu noi", en: "Talk to us" } }}
      />
    </MotionRoot>
  );
}
