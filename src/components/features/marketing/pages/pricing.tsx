"use client";

import { ArrowLink, Bi } from "@/components/features/landing/primitives";
import { MotionRoot } from "../motion";
import { MARKETING_PLANS, TRIAL_DAYS, type MarketingPlan } from "../plans";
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

// Pricing: the three billing plans (middle featured), extra-physician strip,
// full comparison, FAQ. Plan facts come from ../plans, which a unit test keeps
// in line with billing. Monthly only: billing has no annual plan.

const FEATURED = "professional";

function PriceCard({ plan }: { plan: MarketingPlan }) {
  const featured = plan.tier === FEATURED;
  return (
    <div
      data-rv
      className={`relative flex flex-col bg-(--lp-surface) p-8 ${
        featured ? "border-2 border-(--lp-primary)" : "border border-(--lp-hairline)"
      }`}
    >
      {featured && (
        <span className="absolute -top-3 left-8 bg-(--lp-primary) px-2 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-white">
          <Bi ro="Cu Scrib AI" en="With Scrib AI" />
        </span>
      )}
      <div className={CAPTION}>{plan.name}</div>
      <div className="mt-3 font-sans text-5xl font-semibold tracking-[-0.02em] text-(--lp-ink)">
        €{plan.monthlyEur}
        <span className="text-base font-normal text-(--lp-faint)">
          <Bi ro=" /lună" en=" /mo" />
        </span>
      </div>
      <p className={`${SMALL} mt-1 text-(--lp-muted)`}>
        <Bi ro="facturat lunar, fără contract" en="billed monthly, no contract" />
      </p>
      <p className={`${SMALL} mt-5 font-semibold text-(--lp-ink)`}>
        <Bi {...plan.ideal} />
      </p>
      <p className={`${SMALL} mt-1 mb-6 text-(--lp-soft)`}>
        <Bi {...plan.blurb} />
      </p>
      <ul className="mb-8 grid gap-2.5 font-mono text-[13px] text-(--lp-ink)">
        {plan.features.map((f, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <span className="mt-1.5 h-2 w-2 shrink-0 bg-(--lp-primary)" />
            <Bi {...f} />
          </li>
        ))}
      </ul>
      <ArrowLink href="/sign-up" variant={featured ? "primary" : "ghost"} block className="mt-auto h-12">
        <Bi ro={`Începeți cu ${TRIAL_DAYS} zile gratuite`} en={`Start with ${TRIAL_DAYS} free days`} />
      </ArrowLink>
    </div>
  );
}

const everywhere = MARKETING_PLANS.map(() => true);

export function PricingPage() {
  return (
    <MotionRoot>
      <PageHero
        center
        chip={{ number: "01", ro: "Prețuri", en: "Pricing" }}
        title={{ ro: "Mai puțin decât o zi de recepție pe lună.", en: "Less than one day of front-desk pay per month." }}
        lead={{
          ro: `Un abonament lunar pe cabinet, fără contract, cu locul medicului titular inclus. Primele ${TRIAL_DAYS} zile sunt gratuite, pe orice plan.`,
          en: `One monthly subscription per practice, no contract, owner-physician seat included. The first ${TRIAL_DAYS} days are free, on any plan.`,
        }}
      />

      <Section className="pt-0">
        <div className="grid gap-6 md:grid-cols-3">
          {MARKETING_PLANS.map((p) => (
            <PriceCard key={p.tier} plan={p} />
          ))}
        </div>
        <div
          data-rv
          className="mt-6 flex flex-wrap items-center justify-between gap-6 border border-(--lp-hairline) bg-(--lp-panel) p-7"
        >
          <div>
            <div className={CAPTION}>
              <Bi ro="Mai mulți medici" en="More physicians" />
            </div>
            <p className={`${BODY} mt-2 max-w-150 text-(--lp-ink)`}>
              <Bi
                ro="Fiecare medic în plus are propriul loc în abonament, la tariful planului ales. Asistenții, recepționerii și administratorii nu se plătesc separat."
                en="Each additional physician has their own seat in the subscription, at the chosen plan's rate. Assistants, receptionists and administrators are not billed separately."
              />
            </p>
          </div>
          <ArrowLink href="/contact#demo" className="h-12 px-6">
            <Bi ro="Cereți o ofertă" en="Ask for a quote" />
          </ArrowLink>
        </div>
        <p data-rv className={`${CAPTION} mt-6 normal-case`}>
          <Bi ro="Prețurile sunt fără TVA." en="Prices exclude VAT." />
        </p>
      </Section>

      <Section
        chip={{ number: "02", ro: "Comparație", en: "Comparison" }}
        title={{ ro: "Ce conține fiecare plan.", en: "What each plan includes." }}
        className="bg-(--lp-panel)"
      >
        <ComparisonTable
          tiers={MARKETING_PLANS.map((p) => p.name)}
          groups={[
            {
              title: { ro: "Cabinet", en: "Practice" },
              rows: [
                { label: { ro: "Locul medicului titular", en: "Owner-physician seat" }, cells: [{ ro: "Inclus", en: "Included" }, { ro: "Inclus", en: "Included" }, { ro: "Inclus", en: "Included" }] },
                { label: { ro: "Medici în plus", en: "Additional physicians" }, cells: [{ ro: "Loc per medic", en: "Seat per physician" }, { ro: "Loc per medic", en: "Seat per physician" }, { ro: "Loc per medic", en: "Seat per physician" }] },
                { label: { ro: "Roluri: medic, asistent, recepționer, administrator", en: "Roles: physician, assistant, receptionist, administrator" }, cells: everywhere },
              ],
            },
            {
              title: { ro: "Programări și recepție", en: "Scheduling and reception" },
              rows: [
                { label: { ro: "Calendar și programări", en: "Calendar and appointments" }, cells: everywhere },
                { label: { ro: "Recepție pe WhatsApp, cu remindere", en: "WhatsApp reception, with reminders" }, cells: everywhere },
                { label: { ro: "Tabletă la recepție, formulare pe link", en: "Reception tablet, form links" }, cells: everywhere },
                { label: { ro: "Recepția AI la telefon", en: "AI phone reception" }, cells: MARKETING_PLANS.map((p) => p.includesPhone) },
                { label: { ro: "Redirecționarea apelurilor", en: "Call forwarding" }, cells: MARKETING_PLANS.map((p) => p.includesPhone) },
              ],
            },
            {
              title: { ro: "Activitate clinică", en: "Clinical work" },
              rows: [
                { label: { ro: "Fișa pacientului, analize, documente", en: "Patient record, labs, documents" }, cells: everywhere },
                { label: { ro: "Formularele cabinetului", en: "The practice's own forms" }, cells: everywhere },
                { label: { ro: "Scrib AI", en: "Scrib AI" }, cells: MARKETING_PLANS.map((p) => p.includesScribe) },
                { label: { ro: "Asistentul virtual al medicului", en: "The physician's virtual assistant" }, cells: everywhere },
              ],
            },
            {
              title: { ro: "Administrativ", en: "Administration" },
              rows: [
                { label: { ro: "Mesaje de follow-up după vizită", en: "Follow-up messages after a visit" }, cells: everywhere },
                { label: { ro: "Facturi pentru pacienți", en: "Patient invoices" }, cells: everywhere },
                { label: { ro: "Rapoarte", en: "Reports" }, cells: everywhere },
                { label: { ro: "Raportare SIUI către CNAS", en: "SIUI reporting to CNAS" }, cells: [{ ro: "În lucru", en: "In progress" }, { ro: "În lucru", en: "In progress" }, { ro: "În lucru", en: "In progress" }] },
              ],
            },
          ]}
        />
      </Section>

      <Section chip={{ number: "03", ro: "Inclus peste tot", en: "Included everywhere" }} title={{ ro: "Toate planurile includ", en: "All plans include" }}>
        <ul className="grid gap-3 font-mono text-[13px] text-(--lp-ink) md:grid-cols-2 lg:grid-cols-4">
          {[
            [`${TRIAL_DAYS} zile gratuite la început`, `${TRIAL_DAYS} free days to start`],
            ["Date stocate în UE, criptate", "Data stored in the EU, encrypted"],
            ["Consimțământ înregistrat per pacient", "Consent recorded per patient"],
            ["Interfață în limba română", "Interface in Romanian"],
            ["Documentație în aplicație", "In-app documentation"],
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
            {
              q: { ro: `Cum funcționează cele ${TRIAL_DAYS} zile gratuite?`, en: `How do the ${TRIAL_DAYS} free days work?` },
              a: {
                ro: `Alegeți planul și introduceți cardul la ultimul pas al configurării cabinetului. Primele ${TRIAL_DAYS} zile sunt gratuite, iar prima plată se face automat la final. Dacă anulați înainte, din cont, nu plătiți nimic.`,
                en: `Pick a plan and enter your card at the last step of the practice setup. The first ${TRIAL_DAYS} days are free and the first payment is taken automatically at the end. Cancel before then, from your account, and you pay nothing.`,
              },
            },
            {
              q: { ro: "Prețurile includ TVA?", en: "Do prices include VAT?" },
              a: {
                ro: "Nu. Prețurile afișate sunt fără TVA. Factura se emite pe cabinet, cu TVA aplicat conform legii.",
                en: "No. Displayed prices exclude VAT. The invoice is issued to the practice, with VAT applied as required by law.",
              },
            },
            {
              q: { ro: "Pot schimba planul mai târziu?", en: "Can I change plans later?" },
              a: {
                ro: "Da, din cont, în secțiunea Facturare. Scrib AI pornește din planul Professional, recepția AI la telefon din planul Premium.",
                en: "Yes, from your account, under Billing. Scrib AI starts at Professional, the AI phone line at Premium.",
              },
            },
            {
              q: { ro: "Ce se întâmplă cu datele dacă anulez?", en: "What happens to the data if I cancel?" },
              a: {
                ro: "Contul trece în regim de citire: fișele și exporturile rămân disponibile, funcțiile AI se opresc. Fișele medicale nu se șterg, pentru că legea cere păstrarea lor.",
                en: "The account becomes read-only: records and exports stay available, the AI features stop. Medical records are not deleted, because the law requires them to be kept.",
              },
            },
            {
              q: { ro: "Cum se plătește?", en: "How do I pay?" },
              a: {
                ro: "Cu cardul, lunar. Factura se emite automat.",
                en: "By card, monthly. The invoice is issued automatically.",
              },
            },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Nu sunteți sigur ce plan vi se potrivește?", en: "Not sure which plan fits?" }}
        lead={{
          ro: "Spuneți-ne câți medici sunteți și cum arată o zi la recepție. Vă recomandăm planul într-o discuție scurtă.",
          en: "Tell us how many physicians you are and what a day at the front desk looks like. We recommend a plan in a short call.",
        }}
        primary={{ href: "/contact#demo", label: { ro: "Vorbiți cu noi", en: "Talk to us" } }}
      />
    </MotionRoot>
  );
}
