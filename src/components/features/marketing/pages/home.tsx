"use client";

import * as React from "react";
import {
  CalendarCheck,
  FileCheck2,
  Lock,
  Mic,
  PhoneCall,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from "lucide-react";

import { ArrowLink, Bi, DiagramFrame } from "@/components/features/landing/primitives";
import { RecordFlows } from "../illustrations/record-flows";
import { MotionRoot } from "../motion";
import { MARKETING_PLANS } from "../plans";
import {
  CTABand,
  FAQ,
  FeatureGrid,
  H3,
  LABEL,
  PageHero,
  ProductShot,
  Quote,
  Section,
  SMALL,
  StatRow,
  StepFlow,
} from "../primitives";

// Home: the whole platform in one scroll — hero, the four parts, a day in
// the life, real screens, trust, references, pricing teaser, FAQ, CTA.
// Every claim is checked against the code in docs/marketing/texte-landing.md;
// screenshots are real captures of the demo cabinet (public/docs/img).

function FloatingCard({
  className,
  icon,
  ro,
  en,
}: {
  className: string;
  icon: React.ReactNode;
  ro: string;
  en: string;
}) {
  return (
    <div
      data-pop
      className={`absolute z-2 flex items-center gap-2.5 max-sm:hidden border border-(--lp-line) bg-(--lp-surface) px-3 py-2 font-mono text-xs text-(--lp-ink) shadow-[4px_4px_0_var(--lp-primary)] ${className}`}
    >
      <span className="flex h-6 w-6 items-center justify-center bg-(--lp-primary) text-white [&_svg]:size-3.5">
        {icon}
      </span>
      <Bi ro={ro} en={en} />
    </div>
  );
}

const PARTS = [
  {
    part: "scrib",
    icon: <Mic />,
    tier: { ro: "Professional", en: "Professional" },
    title: { ro: "Scrib AI", en: "Scrib AI" },
    body: {
      ro: "Înregistrezi consultația cu acordul pacientului. După vizită primești schița notei pe formularul cabinetului, cu citatul din transcriere lângă fiecare câmp. O confirmi câmp cu câmp.",
      en: "Record the visit with the patient's consent. Afterwards you get the draft note on your practice's form, with the transcript quote beside every field. You confirm it field by field.",
    },
    href: "/scrib-ai",
  },
  {
    part: "asist",
    icon: <Sparkles />,
    title: { ro: "Asistentul medicului", en: "The physician's assistant" },
    body: {
      ro: "Îl întrebi, scris sau cu voce, despre programul zilei și despre pacienții tăi: istoric, medicație, alergii, analize. Programează, mută sau anulează doar după ce confirmi.",
      en: "Ask it, by text or voice, about your day and your patients: history, medication, allergies, labs. It books, moves or cancels only after you confirm.",
    },
    href: "/asistent-virtual",
  },
  {
    part: "pac",
    icon: <Smartphone />,
    title: { ro: "Aplicația pacientului", en: "The patient app" },
    body: {
      ro: "Pacienții primesc confirmarea și mementoul pe email și au aplicația lor: își confirmă, mută și fac programări, completează formularele, scriu recepției și își văd fișa.",
      en: "Patients get the confirmation and reminder by e-mail and have their own app: they confirm, move and book appointments, fill in forms, message the front desk and see their record.",
    },
    href: "/pacienti",
  },
  {
    part: "rec",
    icon: <PhoneCall />,
    tier: { ro: "Premium", en: "Premium" },
    title: { ro: "Recepția AI", en: "AI reception" },
    body: {
      ro: "Preia apelurile la care nu răspunde nimeni la cabinet. Programează, mută sau anulează la telefon, în română, și lasă o sarcină echipei când e nevoie de un om.",
      en: "Picks up the calls nobody at the practice answers. Books, moves or cancels on the phone, in Romanian, and leaves the team a task when a person is needed.",
    },
    href: "/receptie",
  },
];

export function HomePage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Platforma NeuralMed", en: "The NeuralMed platform" }}
        title={{
          ro: "Mai puțin timp pe documentație. Mai mult timp cu pacientul.",
          en: "Less time on documentation. More time with the patient.",
        }}
        lead={{
          ro: "Consultația devine o schiță de notă pe formularul tău. Asistentul îți răspunde despre pacienți și agendă. Pacienții își confirmă, mută și fac programările din aplicația lor. Tu confirmi fiecare câmp și fiecare acțiune.",
          en: "The visit becomes a draft note on your own form. The assistant answers your questions about patients and the agenda. Patients confirm, move and book from their own app. You confirm every field and every action.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Programează demo" en="Book a demo" />
            </ArrowLink>
            <ArrowLink href="/sign-up" variant="ghost" className="h-13 px-6">
              <Bi ro="Creează cont" en="Create an account" />
            </ArrowLink>
          </>
        }
        aside={
          <div className="relative pt-6 pr-4">
            <FloatingCard
              className="-top-1 left-4"
              icon={<CalendarCheck />}
              ro="Pacient · a confirmat prezența din email"
              en="Patient · confirmed from the e-mail"
            />
            <FloatingCard
              className="right-0 top-[58%]"
              icon={<Mic />}
              ro="Scrib · schița e gata de confirmat"
              en="Scribe · draft ready to confirm"
            />
            <ProductShot
              shot="primii-pasi/azi"
              priority
              alt="Ecranul Azi din NeuralMed: programările zilei, fiecare cu starea și formularele ei."
              caption={{
                ro: "Azi: programările zilei, starea fiecăreia și ce mai lipsește înaintea vizitei.",
                en: "Today: the day's appointments, each one's status and what is still missing before the visit.",
              }}
            />
          </div>
        }
      />

      <Section dark className="py-16 md:py-20">
        <StatRow
          items={[
            { value: "0", label: { ro: "note care intră în fișă fără confirmarea ta", en: "notes that enter the record without your confirmation" } },
            { value: "24 h", label: { ro: "înainte, pacientul primește mementoul cu Confirm / Mut / Anulez", en: "before, the patient gets the reminder with Confirm / Move / Cancel" } },
            { value: "1 cont", label: { ro: "pentru pacient, la toate cabinetele unde e programat", en: "per patient, across every practice they book with" } },
            { value: "RO", label: { ro: "transcriere, asistent și recepție în limba română", en: "transcription, assistant and reception in Romanian" } },
          ]}
        />
      </Section>

      <Section
        id="pillars"
        chip={{ number: "02", ro: "Ce face", en: "What it does" }}
        title={{
          ro: "Patru părți. O singură fișă a pacientului.",
          en: "Four parts. One patient record.",
        }}
        lead={{
          ro: "Fiecare parte scrie în aceeași fișă. Ce vine din afara cabinetului (formulare, modificări cerute de pacient) ajunge la tine ca propunere, nu direct în fișă.",
          en: "Every part writes to the same record. What comes from outside the practice (forms, changes a patient asks for) reaches you as a proposal, never straight into the record.",
        }}
      >
        <div className="mb-14 grid gap-10 lg:grid-cols-[1fr_1fr] lg:items-center">
          <DiagramFrame enlarge={false}>
            <RecordFlows />
          </DiagramFrame>
          <div className="grid gap-4">
            {PARTS.map((m) => (
              <a
                key={m.href}
                href={m.href}
                data-part={m.part}
                data-rv
                className="group grid grid-cols-[auto_1fr] items-start gap-4 border border-(--lp-hairline) bg-(--lp-surface) p-5 transition-colors duration-200 hover:border-(--lp-primary) hover:bg-(--lp-panel)"
              >
                <span aria-hidden className="mt-1 text-(--lp-primary) [&_svg]:size-5">
                  {m.icon}
                </span>
                <span>
                  <span className={`${H3} mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1`}>
                    <Bi {...m.title} />
                    {m.tier && (
                      <span className="border border-(--lp-line) px-1.5 py-0.5 font-mono text-[11px] font-normal tracking-[0.06em] uppercase text-(--lp-muted)">
                        <Bi {...m.tier} />
                      </span>
                    )}
                    <span aria-hidden className="font-mono text-sm text-(--lp-primary) opacity-0 transition-all duration-200 group-hover:translate-x-1 group-hover:opacity-100">→</span>
                  </span>
                  <span className={`${SMALL} block text-(--lp-soft)`}>
                    <Bi {...m.body} />
                  </span>
                </span>
              </a>
            ))}
          </div>
        </div>
      </Section>

      <Section
        id="day"
        chip={{ number: "03", ro: "O zi cu NeuralMed", en: "A day with NeuralMed" }}
        title={{
          ro: "De la mementoul de dimineață la fișa din aplicația pacientului.",
          en: "From the morning reminder to the record in the patient's app.",
        }}
        className="bg-(--lp-panel)"
      >
        <StepFlow
          steps={[
            { title: { ro: "07:40 — Pacientul își confirmă prezența", en: "07:40 — The patient confirms" }, body: { ro: "Mementoul de ieri are butoanele Confirm prezența / Mut / Anulez. Un click, iar agenda se actualizează.", en: "Yesterday's reminder has Confirm / Move / Cancel buttons. One click and the agenda updates." } },
            { title: { ro: "09:15 — Consultația, înregistrată", en: "09:15 — The visit, recorded" }, body: { ro: "Pacientul și-a dat acordul o singură dată, la cabinet sau pe tabletă. Pornești înregistrarea și vorbești cu pacientul, nu cu ecranul.", en: "The patient consented once, at the desk or on the tablet. You start recording and talk to the patient, not the screen." } },
            { title: { ro: "09:40 — Schița, între pacienți", en: "09:40 — The draft, between patients" }, body: { ro: "La câteva minute după vizită, schița notei e în coada ta: anamneză, examen, diagnostic și plan, pe formularul tău, cu sursa fiecărui câmp. Confirmi, corectezi sau respingi.", en: "A few minutes after the visit the draft note is in your queue: history, exam, diagnosis and plan, on your form, with each field's source. Confirm, correct or reject." } },
            { title: { ro: "12:00 — „Ce arată analizele doamnei Popescu?”", en: "12:00 — “What do Mrs. Popescu's labs show?”" }, body: { ro: "Asistentul îți arată valorile noi lângă cele anterioare. Îi ceri un control peste trei luni: îți propune ora și o programează după ce confirmi.", en: "The assistant shows the new values beside the earlier ones. Ask for a check-up in three months: it proposes the time and books it once you confirm." } },
            { title: { ro: "18:30 — Recepția e închisă, telefonul nu", en: "18:30 — The desk is closed, the phone isn't" }, body: { ro: "Pe Premium, Recepția AI preia apelul, găsește un loc, cere emailul și i-l repetă literă cu literă, apoi citește programarea și așteaptă „da”.", en: "On Premium, the AI reception takes the call, finds a slot, asks for the e-mail and spells it back, then reads the booking out and waits for a “yes”." } },
            { title: { ro: "A doua zi — Pacientul își deschide aplicația", en: "Next day — The patient opens the app" }, body: { ro: "Sumarul vizitei pe înțelesul lui, Nota ta de la medic, chestionarul de follow-up. Emailul doar îl anunță: în email nu ajung niciodată date clinice.", en: "A plain-language visit summary, your Physician's note, the follow-up questionnaire. The e-mail only announces it: clinical data never goes in an e-mail." } },
          ]}
          aside={
            <ProductShot
              shot="consultatia/schita"
              alt="Revizuirea schiței Scrib AI: câmpurile propuse cu citatul din transcriere și butoanele Confirmă, Editează, Respinge."
              caption={{
                ro: "Revizuirea: fiecare câmp propus, cu citatul din transcriere și Confirmă / Editează / Respinge.",
                en: "Review: every proposed field, with its transcript quote and Confirm / Edit / Reject.",
              }}
            />
          }
        />
      </Section>

      <Section
        id="screens"
        chip={{ number: "04", ro: "Ecranele", en: "The screens" }}
        title={{ ro: "Construit pentru cabinet, nu pentru IT.", en: "Built for the practice, not for IT." }}
        lead={{
          ro: "Rulează în browser, pe calculator, tabletă sau telefon. Inviți medicii și echipa, iar fiecare vede doar ce îi permite rolul.",
          en: "It runs in the browser, on a computer, tablet or phone. Invite your doctors and team; each sees only what their role allows.",
        }}
      >
        <div className="grid gap-10 md:grid-cols-3 md:gap-8">
          <ProductShot shot="pacienti/fisa-medicala" alt="Fișa medicală a unui pacient, cu tab-urile Fișa medicală, Analize, Tratamente, Istoric vizite, Documente, Consimțăminte." caption={{ ro: "Fișa pacientului: istoric, analize, tratamente, documente, consimțăminte.", en: "The patient record: history, labs, treatments, documents, consents." }} />
          <ProductShot shot="programari/calendarul" alt="Calendarul programărilor pe zi, pe medic." caption={{ ro: "Agenda pe medic, cu sursa fiecărei programări: telefon, recepție, aplicația pacientului, venit direct.", en: "The agenda per doctor, with each booking's source: phone, front desk, patient app, walk-in." }} />
          <ProductShot shot="asistent-ai/panou" alt="Panoul asistentului deschis lângă o fișă." caption={{ ro: "Asistentul, lângă fișa pacientului: întrebi, primești, confirmi.", en: "The assistant beside the patient record: ask, get the answer, confirm." }} />
        </div>
      </Section>

      <Section
        id="trust"
        chip={{ number: "05", ro: "Încredere", en: "Trust" }}
        title={{ ro: "Decizia clinică rămâne a medicului. Întotdeauna.", en: "The clinical decision stays with the physician. Always." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          columns={4}
          items={[
            { icon: <ShieldCheck />, title: { ro: "GDPR din arhitectură", en: "GDPR by design" }, body: { ro: "Consimțământ înregistrat per pacient. Date găzduite în UE. Datele clinice ale unui medic nu le vede nici administratorul cabinetului.", en: "Consent recorded per patient. Data hosted in the EU. A physician's clinical data stays hidden even from the practice admin." } },
            { icon: <Lock />, title: { ro: "Nimic în fișă fără tine", en: "Nothing enters the record without you" }, body: { ro: "Schițele Scrib AI, formularele completate și modificările cerute de pacient ajung la tine ca propuneri. Nota confirmată nu se mai modifică, doar se completează.", en: "Scrib AI drafts, completed forms and changes patients ask for reach you as proposals. A confirmed note can't be changed, only amended." } },
            { icon: <FileCheck2 />, title: { ro: "Jurnal de acces", en: "Access log" }, body: { ro: "Cine a deschis fișa, cine a schimbat ce și când. Îl exporți din Rapoarte.", en: "Who opened the record, who changed what, and when. Export it from Reports." } },
            { icon: <CalendarCheck />, title: { ro: "Spune că e asistent", en: "Says it is an assistant" }, body: { ro: "La telefon, Recepția AI spune din prima frază că e un asistent automat. Asistentul nu pune diagnostice și nu recomandă tratamente.", en: "On the phone, the AI reception says in its first sentence that it is an automated assistant. The assistant never diagnoses or recommends treatment." } },
          ]}
        />
      </Section>

      <Section
        id="refs"
        chip={{ number: "06", ro: "Referințe", en: "References" }}
        title={{ ro: "Ce spun medicii care pleacă acasă la timp.", en: "What doctors who leave on time say." }}
      >
        <div className="grid gap-6 md:grid-cols-3">
          <Quote text={{ ro: "Nu-mi mai termin notele acasă. Semnez între pacienți și gata.", en: "I don't finish my notes at home anymore. I sign between patients and that's it." }} who="Dr. M. Ionescu" where={{ ro: "Medicină de familie, Cluj", en: "Family medicine, Cluj" }} />
          <Quote text={{ ro: "Recepția răspunde și sâmbăta la 23:00. Luni dimineața agenda e plină.", en: "Reception answers at 11 pm on a Saturday. Monday morning the agenda is full." }} who="Dr. A. Radu" where={{ ro: "Cardiologie, București", en: "Cardiology, Bucharest" }} />
          <Quote text={{ ro: "Am întrebat «cine a depășit monitorizarea?» și am avut lista în două secunde.", en: "I asked “who's overdue for monitoring?” and had the list in two seconds." }} who="Dr. E. Popa" where={{ ro: "Diabet și nutriție, Iași", en: "Diabetes & nutrition, Iași" }} />
        </div>
      </Section>

      <Section
        dark
        chip={{ number: "07", ro: "Prețuri", en: "Pricing" }}
        title={{ ro: "Un abonament lunar pe cabinet.", en: "One monthly subscription per practice." }}
        lead={{
          ro: "Fără contract, fără costuri de instalare. Locul medicului titular e inclus, iar asistentele, recepția și administratorii nu se plătesc.",
          en: "No contract, no setup fees. The owner-physician seat is included; assistants, front desk and admins are free.",
        }}
      >
        <div className="grid gap-px border border-[#3d3b3b] bg-[#3d3b3b] md:grid-cols-3">
          {MARKETING_PLANS.map((plan) => (
            <div key={plan.tier} data-rv className="bg-ink p-7">
              <div className={`${LABEL} text-(--lp-on-dark-muted)`}>{plan.name}</div>
              <div className="mt-2 font-sans text-4xl font-semibold text-white">
                €{plan.monthlyEur}
                <span className="text-base font-normal text-(--lp-on-dark)"><Bi ro=" /lună" en=" /mo" /></span>
              </div>
              <p className={`${SMALL} mt-2 text-(--lp-on-dark)`}>
                <Bi {...plan.short} />
              </p>
            </div>
          ))}
        </div>
        <div data-rv className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
          <ArrowLink href="/pricing" variant="light" className="h-12 px-6">
            <Bi ro="Compară planurile" en="Compare plans" />
          </ArrowLink>
          <span className="font-mono text-[13px] text-(--lp-on-dark-muted)">
            <Bi ro="Prețuri fără TVA. La plata anuală, 2 luni gratuite." en="Prices exclude VAT. Pay yearly and get 2 months free." />
          </span>
        </div>
      </Section>

      <Section chip={{ number: "08", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări frecvente", en: "Frequently asked" }}>
        <FAQ
          items={[
            { q: { ro: "Pune asistentul diagnostice sau recomandă tratamente?", en: "Does the assistant diagnose or recommend treatment?" }, a: { ro: "Nu. Răspunde din datele din fișă și propune acțiuni administrative (programări, Nota de la medic), pe care le confirmi tu. Decizia clinică e a ta.", en: "No. It answers from the record and proposes administrative actions (bookings, a Physician's note) that you confirm. The clinical decision is yours." } },
            { q: { ro: "Cât durează până pornim?", en: "How long until we're up and running?" }, a: { ro: "Contul, cabinetul și echipa se fac în aceeași zi, din browser. Recepția AI (Premium) are nevoie de un număr alocat de noi: pentru numerele din România durează câteva zile lucrătoare, apoi activezi redirecționarea de pe telefonul cabinetului.", en: "The account, the practice and the team are set up the same day, in the browser. The AI reception (Premium) needs a number we allocate: for Romanian numbers that takes a few working days, then you turn on forwarding from the practice phone." } },
            { q: { ro: "Unde sunt stocate datele pacienților?", en: "Where is patient data stored?" }, a: { ro: "În UE, criptate, separate pe cabinet. Furnizorul de transcriere nu păstrează nimic, iar textul ajunge la modelul care scrie schița fără datele de identitate ale pacientului.", en: "In the EU, encrypted, separated per practice. The transcription provider keeps nothing, and the text reaches the model that writes the draft without the patient's identity data." } },
            { q: { ro: "Funcționează cu formularele pe care le folosim deja?", en: "Does it work with the forms we already use?" }, a: { ro: "Da. Încarci formularul (PDF sau document) și NeuralMed îl transformă într-un formular editabil. Scrib AI scrie apoi schița pe el.", en: "Yes. Upload the form (PDF or document) and NeuralMed turns it into an editable form. Scrib AI then writes its draft on it." } },
            { q: { ro: "Pot începe fără Scrib AI?", en: "Can I start without Scrib AI?" }, a: { ro: "Da. Starter are agenda, fișa, formularele, documentele, asistentul și aplicația pacientului. Scrib AI vine în Professional, Recepția AI la telefon în Premium.", en: "Yes. Starter has the agenda, records, forms, documents, the assistant and the patient app. Scrib AI comes with Professional, the AI phone reception with Premium." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Vezi NeuralMed pe formularele cabinetului tău.", en: "See NeuralMed on your own practice forms." }}
        lead={{ ro: "O oră online sau, în București, la cabinet. Trimite-ne dinainte un formular și îl vezi completat de Scrib AI.", en: "One hour online or, in Bucharest, at your practice. Send us a form beforehand and watch Scrib AI fill it in." }}
      />
    </MotionRoot>
  );
}
