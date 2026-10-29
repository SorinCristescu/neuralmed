"use client";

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
// in line with billing. Monthly only: billing has no annual plan. Every
// account starts on Starter at sign-up (the chosen plan is not carried
// through), so only the Starter card says "Creează cont"; the paid tiers send
// the visitor to a conversation instead.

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
        <span className="absolute -top-3 left-8 bg-(--lp-primary) px-2 py-1 font-mono text-xs uppercase tracking-[0.06em] text-white">
          <Bi ro="Cu Scrib AI" en="With Scrib AI" />
        </span>
      )}
      <div className={LABEL}>{plan.name}</div>
      <div className="mt-3 font-sans text-5xl font-semibold tracking-[-0.02em] text-(--lp-ink)">
        €{plan.monthlyEur}
        <span className="text-base font-normal text-(--lp-muted)">
          <Bi ro=" /lună" en=" /mo" />
        </span>
      </div>
      <p className={`${SMALL} mt-1 text-(--lp-muted)`}>
        <Bi ro="pe lună, fără TVA · fără contract" en="per month, excl. VAT · no contract" />
      </p>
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
          <Bi ro="Creează cont" en="Create an account" />
        </ArrowLink>
      ) : (
        <ArrowLink href="/contact#demo" variant={featured ? "primary" : "ghost"} block className="mt-auto h-12">
          <Bi ro="Vorbește cu noi" en="Talk to us" />
        </ArrowLink>
      )}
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
        title={{ ro: "Un abonament pe cabinet. Fără contract.", en: "One subscription per practice. No contract." }}
        lead={{
          ro: "Plătești lunar, pe cabinet, iar locul medicului titular e inclus. Asistentele, recepția și administratorii nu se plătesc. Diferența dintre planuri: Scrib AI vine în Professional, Recepția AI la telefon în Premium.",
          en: "You pay monthly, per practice, with the owner-physician seat included. Assistants, front desk and admins are free. The difference between plans: Scrib AI comes with Professional, the AI phone reception with Premium.",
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
            <div className={LABEL}>
              <Bi ro="Mai mulți medici" en="More physicians" />
            </div>
            <p className={`${BODY} mt-2 max-w-150 text-(--lp-ink)`}>
              <Bi
                ro="Fiecare medic în plus are propriul loc în abonament. Asistentele, recepția și administratorii nu se plătesc separat. Îți trimitem oferta pentru numărul tău de medici."
                en="Each additional physician has their own seat in the subscription. Assistants, front desk and admins are not billed separately. We send you a quote for your number of physicians."
              />
            </p>
          </div>
          <ArrowLink href="/contact#demo" className="h-12 px-6">
            <Bi ro="Cere o ofertă" en="Ask for a quote" />
          </ArrowLink>
        </div>
        <p data-rv className={`${CAPTION} mt-6`}>
          <Bi ro="Prețurile sunt fără TVA. Facturare lunară, cu cardul; nu există plan anual." en="Prices exclude VAT. Billed monthly, by card; there is no annual plan." />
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
                { label: { ro: "Roluri: medic, asistentă, recepție, administrator", en: "Roles: physician, assistant, front desk, admin" }, cells: everywhere },
              ],
            },
            {
              title: { ro: "Programări și recepție", en: "Scheduling and reception" },
              rows: [
                { label: { ro: "Calendar și programări", en: "Calendar and appointments" }, cells: everywhere },
                { label: { ro: "Confirmări și mementouri pe email", en: "E-mail confirmations and reminders" }, cells: everywhere },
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
            ["Consimțământ înregistrat per pacient", "Consent recorded per patient"],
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
                ro: "Nu. Prețurile afișate sunt fără TVA. Factura se emite pe cabinet, cu TVA aplicat conform legii.",
                en: "No. Displayed prices exclude VAT. The invoice is issued to the practice, with VAT applied as required by law.",
              },
            },
            {
              q: { ro: "Cum aleg sau schimb planul?", en: "How do I choose or change plans?" },
              a: {
                ro: "Contul pornește pe Starter. Planul îl alegi sau îl schimbi din Profil › Contul meu › Alege planul. Scrib AI pornește din Professional, Recepția AI la telefon din Premium.",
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
                ro: "Cu cardul, lunar. Factura se emite automat.",
                en: "By card, monthly. The invoice is issued automatically.",
              },
            },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Nu ești sigur ce plan ți se potrivește?", en: "Not sure which plan fits?" }}
        lead={{
          ro: "Spune-ne câți medici sunteți și cum arată o zi la recepție. Îți recomandăm planul într-o discuție scurtă.",
          en: "Tell us how many physicians you are and what a day at the front desk looks like. We recommend a plan in a short call.",
        }}
        primary={{ href: "/contact#demo", label: { ro: "Vorbește cu noi", en: "Talk to us" } }}
      />
    </MotionRoot>
  );
}
