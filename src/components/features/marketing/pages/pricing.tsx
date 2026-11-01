"use client";

import * as React from "react";

import { ArrowLink, Bi } from "@/components/features/landing/primitives";
import { MotionRoot } from "../motion";
import { MARKETING_PLANS, type MarketingPlan } from "../plans";
import {
  BODY,
  CAPTION,
  LABEL,
  ComparisonTable,
  CTABand,
  FAQ,
  PageHero,
  Section,
  SMALL,
} from "../primitives";

// Pricing: the three billing plans (middle featured), extra-physician strip,
// full comparison, FAQ. Plan facts come from ../plans, which a unit test keeps
// in line with billing. Monthly or annual (2 months free, the default view);
// the annual prices are their own Stripe prices (billing/server/stripe.ts). Every
// account starts on Starter at sign-up (the chosen plan is not carried
// through), so only the Starter card says "Creează cont"; the paid tiers send
// the visitor to a conversation instead.

const FEATURED = "professional";

type Period = "year" | "month";

const eur = (n: number) => `€${n.toLocaleString("ro-RO")}`;

function PeriodSwitch({ period, onChange }: { period: Period; onChange: (p: Period) => void }) {
  const options: { value: Period; ro: string; en: string }[] = [
    { value: "year", ro: "Anual · două luni gratuite", en: "Yearly · 2 months free" },
    { value: "month", ro: "Lunar", en: "Monthly" },
  ];
  return (
    <div
      role="group"
      aria-label="Perioada de facturare"
      className="mx-auto mb-8 flex w-fit border border-(--lp-line)"
    >
      {options.map((o, i) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={period === o.value}
          onClick={() => onChange(o.value)}
          className={`flex min-h-11 cursor-pointer items-center px-5 font-mono text-xs uppercase tracking-[0.04em] transition-colors duration-150 ${
            i > 0 ? "border-l border-(--lp-line)" : ""
          } ${
            period === o.value
              ? "bg-(--lp-primary) text-white"
              : "bg-(--lp-surface) text-(--lp-ink) hover:bg-(--lp-panel)"
          }`}
        >
          <Bi ro={o.ro} en={o.en} />
        </button>
      ))}
    </div>
  );
}

function PriceCard({ plan, period }: { plan: MarketingPlan; period: Period }) {
  const featured = plan.tier === FEATURED;
  const yearly = period === "year";
  return (
    <div
      data-rv
      className={`relative flex flex-col bg-(--lp-surface) p-8 ${
        featured ? "border-2 border-(--lp-primary)" : "border border-(--lp-hairline)"
      }`}
    >
      {featured && (
        <span className="absolute -top-3 left-8 bg-(--lp-primary) px-2 py-1 font-mono text-xs uppercase tracking-[0.06em] text-white">
          <Bi ro="Cu Scrib AI" en="With Scrib AI" />
        </span>
      )}
      <div className={LABEL}>{plan.name}</div>
      <div className="mt-3 font-sans text-5xl font-semibold tracking-[-0.02em] text-(--lp-ink) tabular-nums">
        {eur(yearly ? Math.round(plan.annualEur / 12) : plan.monthlyEur)}
        <span className="text-base font-normal text-(--lp-muted)">
          <Bi ro=" /lună" en=" /mo" />
        </span>
      </div>
      {yearly ? (
        <p className={`${SMALL} mt-1 text-(--lp-muted)`}>
          <Bi
            ro={<>{eur(plan.annualEur)} facturat anual, fără TVA · <s>{eur(plan.monthlyEur * 12)}</s></>}
            en={<>{eur(plan.annualEur)} billed yearly, excl. VAT · <s>{eur(plan.monthlyEur * 12)}</s></>}
          />
        </p>
      ) : (
        <p className={`${SMALL} mt-1 text-(--lp-muted)`}>
          <Bi ro="facturat lunar, fără TVA · fără contract" en="billed monthly, excl. VAT · no contract" />
        </p>
      )}
      <p className={`${SMALL} mt-5 font-semibold text-(--lp-ink)`}>
        <Bi {...plan.ideal} />
      </p>
      <p className={`${SMALL} mt-1 mb-6 text-(--lp-soft)`}>
        <Bi {...plan.blurb} />
      </p>
      <ul className="mb-8 grid gap-2.5 font-mono text-sm text-(--lp-ink)">
        {plan.features.map((f, i) => (
          <li key={i} className="flex items-start gap-2.5">
            <span aria-hidden className="mt-1.5 h-2 w-2 shrink-0 bg-(--lp-primary)" />
            <Bi {...f} />
          </li>
        ))}
      </ul>
      {plan.tier === "starter" ? (
        <ArrowLink href="/sign-up" variant="ghost" block className="mt-auto h-12">
          <Bi ro="Creați cont" en="Create an account" />
        </ArrowLink>
      ) : (
        <ArrowLink href="/contact#demo" variant={featured ? "primary" : "ghost"} block className="mt-auto h-12">
          <Bi ro="Vorbiți cu noi" en="Talk to us" />
        </ArrowLink>
      )}
    </div>
  );
}

const everywhere = MARKETING_PLANS.map(() => true);

export function PricingPage() {
  const [period, setPeriod] = React.useState<Period>("year");
  return (
    <MotionRoot>
      <PageHero
        center
        chip={{ number: "01", ro: "Prețuri", en: "Pricing" }}
        title={{ ro: "Un singur abonament pentru tot cabinetul. Fără contract.", en: "One subscription per practice. No contract." }}
        lead={{
          ro: "Plătiți pentru tot cabinetul, lunar sau anual, cu două luni gratuite, iar locul medicului titular este inclus. Asistentele, recepția și administratorii nu se plătesc. Diferența dintre planuri: Scrib AI este inclus de la Professional, iar Recepția AI la telefon, în Premium.",
          en: "You pay per practice, monthly or yearly with 2 months free, with the owner-physician seat included. Assistants, front desk and admins are free. The difference between plans: Scrib AI comes with Professional, the AI phone reception with Premium.",
        }}
      />

      <Section className="pt-0">
        <PeriodSwitch period={period} onChange={setPeriod} />
        <div className="grid gap-6 md:grid-cols-3">
          {MARKETING_PLANS.map((p) => (
            <PriceCard key={p.tier} plan={p} period={period} />
          ))}
        </div>
        <div
          data-rv
          className="mt-6 flex flex-wrap items-center justify-between gap-6 border border-(--lp-hairline) bg-(--lp-panel) p-7"
        >
          <div>
            <div className={LABEL}>
              <Bi ro="Mai mulți medici" en="More physicians" />
            </div>
            <p className={`${BODY} mt-2 max-w-150 text-(--lp-ink)`}>
              <Bi
                ro="Fiecare medic în plus are propriul loc în abonament. Asistentele, recepția și administratorii nu se plătesc separat. Vă trimitem oferta pentru numărul de medici din cabinetul dumneavoastră."
                en="Each additional physician has their own seat in the subscription. Assistants, front desk and admins are not billed separately. We send you a quote for your number of physicians."
              />
            </p>
          </div>
          <ArrowLink href="/contact#demo" className="h-12 px-6">
            <Bi ro="Solicitați o ofertă" en="Ask for a quote" />
          </ArrowLink>
        </div>
        <p data-rv className={`${CAPTION} mt-6`}>
          <Bi ro="Prețurile nu includ TVA. Plata anuală înseamnă 10 luni plătite pentru 12; locurile medicilor în plus urmează aceeași perioadă. Plata se face cu cardul." en="Prices exclude VAT. Yearly means 10 months paid for 12; extra physician seats follow the same period. Payment is by card." />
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
                { label: { ro: "Medici în plus", en: "Additional physicians" }, cells: [{ ro: "Un loc pentru fiecare", en: "Seat per physician" }, { ro: "Un loc pentru fiecare", en: "Seat per physician" }, { ro: "Un loc pentru fiecare", en: "Seat per physician" }] },
                { label: { ro: "Roluri: medic, asistentă, recepție, administrator", en: "Roles: physician, assistant, front desk, admin" }, cells: everywhere },
              ],
            },
            {
              title: { ro: "Programări și recepție", en: "Scheduling and reception" },
              rows: [
                { label: { ro: "Calendar și programări", en: "Calendar and appointments" }, cells: everywhere },
                { label: { ro: "Confirmări și mementouri pe e-mail", en: "E-mail confirmations and reminders" }, cells: everywhere },
                { label: { ro: "Aplicația pacientului: programări, formulare, Mesaje, fișă", en: "The patient app: appointments, forms, Messages, record" }, cells: everywhere },
                { label: { ro: "Tableta din recepție", en: "The reception tablet" }, cells: everywhere },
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
                { label: { ro: "Asistentul medicului", en: "The physician's assistant" }, cells: everywhere },
              ],
            },
            {
              title: { ro: "Administrativ", en: "Administration" },
              rows: [
                { label: { ro: "Chestionar de follow-up în aplicația pacientului", en: "Follow-up questionnaire in the patient app" }, cells: everywhere },
                { label: { ro: "Rapoarte și exporturi", en: "Reports and exports" }, cells: everywhere },
                { label: { ro: "Verificarea asiguratului CNAS", en: "CNAS insured-status check" }, cells: everywhere },
                { label: { ro: "Raportare SIUI către CNAS", en: "SIUI reporting to CNAS" }, cells: [{ ro: "În lucru", en: "In progress" }, { ro: "În lucru", en: "In progress" }, { ro: "În lucru", en: "In progress" }] },
              ],
            },
          ]}
        />
      </Section>

      <Section chip={{ number: "03", ro: "Inclus peste tot", en: "Included everywhere" }} title={{ ro: "Toate planurile includ", en: "All plans include" }}>
        <ul className="grid gap-3 font-mono text-sm text-(--lp-ink) md:grid-cols-2 lg:grid-cols-4">
          {[
            ["Asistente, recepție și administratori fără cost", "Assistants, front desk and admins at no cost"],
            ["Date stocate în UE, criptate", "Data stored in the EU, encrypted"],
            ["Consimțământ înregistrat pentru fiecare pacient", "Consent recorded per patient"],
            ["Interfață în limba română", "Interface in Romanian"],
            ["Documentație în aplicație", "In-app documentation"],
            ["Actualizări incluse", "Updates included"],
            ["Anulare oricând, din cont", "Cancel any time, from your account"],
            ["Fără costuri de instalare", "No setup fees"],
          ].map(([ro, en], i) => (
            <li key={i} data-rv className="flex items-center gap-3 border border-(--lp-hairline) bg-(--lp-surface) px-4 py-3">
              <span aria-hidden className="h-2.5 w-2.5 shrink-0 bg-(--lp-primary)" />
              <Bi ro={ro} en={en} />
            </li>
          ))}
        </ul>
      </Section>

      <Section chip={{ number: "04", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări despre facturare", en: "Billing questions" }} className="bg-(--lp-panel)">
        <FAQ
          items={[
            {
              q: { ro: "Prețurile includ TVA?", en: "Do prices include VAT?" },
              a: {
                ro: "Nu. Prețurile afișate nu includ TVA. Factura se emite pe numele cabinetului, cu TVA aplicat conform legii.",
                en: "No. Displayed prices exclude VAT. The invoice is issued to the practice, with VAT applied as required by law.",
              },
            },
            {
              q: { ro: "Cum aleg sau cum schimb planul?", en: "How do I choose or change plans?" },
              a: {
                ro: "Contul pornește pe planul Starter. Planul îl alegeți sau îl schimbați din Profil › Contul meu › Alege planul. Scrib AI este inclus de la Professional, iar Recepția AI la telefon, în Premium.",
                en: "Your account starts on Starter. You pick or change the plan under Profile › My account › Choose plan. Scrib AI starts at Professional, the AI phone reception at Premium.",
              },
            },
            {
              q: { ro: "Ce se întâmplă cu datele dacă anulez?", en: "What happens to the data if I cancel?" },
              a: {
                ro: "Funcțiile AI se opresc. Fișele, documentele și exporturile rămân ale cabinetului și nu se șterg, pentru că legea cere păstrarea lor.",
                en: "The AI features stop. Records, documents and exports stay with the practice and are not deleted, because the law requires them to be kept.",
              },
            },
            {
              q: { ro: "Cum se plătește?", en: "How do I pay?" },
              a: {
                ro: "Cu cardul, lunar sau anual. La plata anuală plătiți 10 luni pentru 12. Factura se emite automat.",
                en: "By card, monthly or yearly. Yearly, you pay 10 months for 12. The invoice is issued automatically.",
              },
            },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Nu sunteți sigur ce plan vi se potrivește?", en: "Not sure which plan fits?" }}
        lead={{
          ro: "Spuneți-ne câți medici sunteți și cum arată o zi la recepție. Vă recomandăm planul potrivit într-o discuție scurtă.",
          en: "Tell us how many physicians you are and what a day at the front desk looks like. We recommend a plan in a short call.",
        }}
        primary={{ href: "/contact#demo", label: { ro: "Vorbiți cu noi", en: "Talk to us" } }}
      />
    </MotionRoot>
  );
}
