"use client";

import * as React from "react";
import {
  EyeOff,
  FileCheck2,
  Lock,
  Mic,
  PhoneCall,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from "lucide-react";

import { ArrowLink, Bi, DiagramFrame } from "@/components/features/landing/primitives";
import { HomeFlow } from "../illustrations/home-flow";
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

const PARTS = [
  {
    part: "scrib",
    icon: <Mic />,
    tier: { ro: "Professional", en: "Professional" },
    title: { ro: "Scrib AI", en: "Scrib AI" },
    body: {
      ro: "Înregistrați consultația cu acordul pacientului. După vizită, schița notei este gata pe formularul cabinetului, cu citatul din transcriere lângă fiecare câmp. O confirmați câmp cu câmp și plecați acasă cu notele încheiate.",
      en: "Record the visit with the patient's consent. Afterwards the draft note is on your practice's form, with the transcript quote beside every field. You confirm it field by field and go home with your notes done.",
    },
    href: "/scrib-ai",
  },
  {
    part: "asist",
    icon: <Sparkles />,
    title: { ro: "Asistentul medicului", en: "The physician's assistant" },
    body: {
      ro: "Îl întrebați, în scris sau cu voce, ce aveți azi în program sau ce medicație, alergii și analize are un pacient. Vă răspunde din fișă, fără să mai căutați prin ea. Programează, mută sau anulează doar după ce confirmați.",
      en: "Ask it, by text or voice, what is on today or what medication, allergies and labs a patient has. It answers from the record, so you don't dig through tabs. It books, moves or cancels only after you confirm.",
    },
    href: "/asistent-virtual",
  },
  {
    part: "pac",
    icon: <Smartphone />,
    title: { ro: "Aplicația pacientului", en: "The patient app" },
    body: {
      ro: "Pacienții primesc confirmarea și mementoul pe e-mail. În aplicația lor își confirmă, mută sau fac programări, completează formularele, scriu recepției și își văd fișa, fără să sune la cabinet.",
      en: "Patients get the confirmation and reminder by e-mail. In their own app they confirm, move or book appointments, fill in forms, message the front desk and see their record, without calling the practice.",
    },
    href: "/pacienti",
  },
  {
    part: "rec",
    icon: <PhoneCall />,
    tier: { ro: "Premium", en: "Premium" },
    title: { ro: "Recepția AI", en: "AI reception" },
    body: {
      ro: "Preia apelurile la care nu răspunde nimeni la cabinet. Programează, mută sau anulează la telefon, în limba română, și lasă o sarcină echipei atunci când este nevoie de un om.",
      en: "Picks up the calls nobody at the practice answers. Books, moves or cancels on the phone, in Romanian, and leaves the team a task when a person is needed.",
    },
    href: "/receptie",
  },
];

export function HomePage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Pentru cabinete medicale private", en: "For private medical practices" }}
        title={{
          ro: "Mai puțin timp pe documentație. Mai mult timp cu pacientul.",
          en: "Less time on documentation. More time with the patient.",
        }}
        lead={{
          ro: "Înregistrați consultația, iar Scrib AI scrie nota pe formularul cabinetului dumneavoastră, în limba română. O confirmați câmp cu câmp, între pacienți, nu seara acasă. Agenda, fișa pacientului, aplicația pacienților și Recepția AI sunt în aceeași platformă.",
          en: "Record the visit and Scrib AI writes the note on your practice's own form, in Romanian. You confirm it field by field between patients, not at home in the evening. The agenda, patient records, the patient app and the AI reception live in one platform.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Solicitați acces la demo" en="Get demo access" />
            </ArrowLink>
            <ArrowLink href="/sign-up" variant="ghost" className="h-13 px-6">
              <Bi ro="Creați contul cabinetului" en="Create your practice account" />
            </ArrowLink>
            <p className="basis-full pt-1 font-mono text-[13px] text-(--lp-muted)">
              <Bi
                ro="Primiți pe e-mail linkul către un cabinet demo, valabil 14 zile. O oră online cu echipa noastră, doar dacă doriți."
                en="The demo-practice link comes by e-mail and is valid for 14 days. An hour online with the team, only if you want it."
              />
            </p>
          </>
        }
        aside={<HomeFlow />}
      />

      <Section dark className="py-16 md:py-20">
        <StatRow
          items={[
            { value: "0", label: { ro: "note intrate în fișă fără confirmarea dumneavoastră", en: "notes that enter the record without your confirmation" } },
            { value: "24 h", label: { ro: "înaintea vizitei, pacientul primește mementoul și își confirmă, mută sau anulează programarea fără să sune", en: "before the visit, the patient gets the reminder and confirms, moves or cancels without calling" } },
            { value: "€0", label: { ro: "pentru asistente, recepție și administratori: plătiți doar locurile de medic", en: "for assistants, front desk and admins: you pay only for physician seats" } },
            { value: "UE", label: { ro: "datele pacienților sunt găzduite în Uniunea Europeană", en: "patient data is hosted in the European Union" } },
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
          ro: "Toate patru scriu în aceeași fișă. Ce vine din afara cabinetului, de la formulare la datele declarate de pacient, ajunge la dumneavoastră ca propunere, nu direct în fișă.",
          en: "Every part writes to the same record. What comes from outside the practice, from forms to what a patient declares, reaches you as a proposal, never straight into the record.",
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
            { title: { ro: "07:40 — Pacientul își confirmă prezența", en: "07:40 — The patient confirms" }, body: { ro: "Mementoul primit ieri are butoanele Confirm prezența, Mut și Anulez. Un clic, iar agenda dumneavoastră se actualizează.", en: "Yesterday's reminder has Confirm, Move and Cancel buttons. One click and your agenda updates." } },
            { title: { ro: "09:15 — Consultația, înregistrată", en: "09:15 — The visit, recorded" }, body: { ro: "Pacientul și-a dat acordul o singură dată, la recepție sau pe tabletă. Porniți înregistrarea și vorbiți cu pacientul, nu cu ecranul.", en: "The patient consented once, at the front desk or on the tablet. You start recording and talk to the patient, not the screen." } },
            { title: { ro: "09:40 — Schița, între doi pacienți", en: "09:40 — The draft, between patients" }, body: { ro: "La câteva minute după vizită, schița notei vă așteaptă: anamneză, examen, diagnostic și plan, pe formularul dumneavoastră, cu sursa fiecărui câmp. O confirmați, o corectați sau o respingeți.", en: "A few minutes after the visit the draft note is waiting: history, exam, diagnosis and plan, on your form, with each field's source. Confirm, correct or reject it." } },
            { title: { ro: "12:00 — „Ce arată analizele doamnei Popescu?”", en: "12:00 — “What do Mrs. Popescu's labs show?”" }, body: { ro: "Asistentul vă arată valorile noi lângă cele anterioare. Îi cereți un control peste trei luni: vă propune ora și face programarea după ce confirmați.", en: "The assistant shows the new values beside the earlier ones. Ask for a check-up in three months: it proposes the time and books it once you confirm." } },
            { title: { ro: "18:30 — Recepția e închisă, telefonul nu", en: "18:30 — The desk is closed, the phone isn't" }, body: { ro: "Pe planul Premium, Recepția AI preia apelul, găsește un loc liber, cere adresa de e-mail și o repetă literă cu literă, apoi citește programarea și așteaptă confirmarea pacientului.", en: "On Premium, the AI reception takes the call, finds a free slot, asks for the e-mail and spells it back, then reads the booking out and waits for the patient to confirm." } },
            { title: { ro: "A doua zi — Pacientul își deschide aplicația", en: "Next day — The patient opens the app" }, body: { ro: "Găsește sumarul vizitei pe înțelesul lui, Nota de la medic și chestionarul de follow-up. E-mailul doar îl anunță: datele clinice nu ajung niciodată într-un e-mail.", en: "They find a plain-language visit summary, your Physician's note and the follow-up questionnaire. The e-mail only announces it: clinical data never goes into an e-mail." } },
          ]}
          aside={
            <ProductShot
              shot="consultatia/schita"
              alt="Revizuirea schiței Scrib AI: câmpurile propuse cu citatul din transcriere și butoanele Confirmă, Editează, Respinge."
              caption={{
                ro: "Revizuirea: fiecare câmp propus, cu citatul din transcriere și butoanele Confirmă, Editează, Respinge.",
                en: "Review: every proposed field, with its transcript quote and Confirm / Edit / Reject.",
              }}
            />
          }
        />
      </Section>

      <Section
        id="screens"
        chip={{ number: "04", ro: "Ecranele", en: "The screens" }}
        title={{ ro: "Gândit pentru cabinet, nu pentru departamentul IT.", en: "Built for the practice, not for IT." }}
        lead={{
          ro: "Rulează în browser, pe calculator, tabletă sau telefon. Invitați medicii și echipa, iar fiecare vede doar ce îi permite rolul.",
          en: "It runs in the browser, on a computer, tablet or phone. Invite your doctors and team; each sees only what their role allows.",
        }}
      >
        <div className="grid gap-10 md:grid-cols-3 md:gap-8">
          <ProductShot shot="pacienti/fisa-medicala" alt="Fișa medicală a unui pacient, cu tab-urile Fișa medicală, Analize, Tratamente, Istoric vizite, Documente, Consimțăminte." caption={{ ro: "Fișa pacientului: istoric, analize, tratamente, documente, consimțăminte.", en: "The patient record: history, labs, treatments, documents, consents." }} />
          <ProductShot shot="programari/calendarul" alt="Calendarul programărilor pe zi, pe medic." caption={{ ro: "Agenda fiecărui medic: toate programările, cu starea lor și canalul prin care au venit.", en: "The agenda per doctor: every appointment, with its status and the channel it came through." }} />
          <ProductShot shot="asistent-ai/panou" alt="Panoul asistentului deschis lângă o fișă." caption={{ ro: "Asistentul, lângă fișa pacientului: întrebați, primiți răspunsul, confirmați.", en: "The assistant beside the patient record: ask, get the answer, confirm." }} />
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
            { icon: <ShieldCheck />, title: { ro: "GDPR din arhitectură", en: "GDPR by design" }, body: { ro: "Consimțământul se înregistrează pentru fiecare pacient. Datele sunt găzduite în UE. Notele unui medic nu le vede nici administratorul cabinetului.", en: "Consent is recorded per patient. Data is hosted in the EU. A physician's notes stay hidden even from the practice admin." } },
            { icon: <Lock />, title: { ro: "Nimic în fișă fără acordul dumneavoastră", en: "Nothing enters the record without you" }, body: { ro: "Schițele Scrib AI, răspunsurile la formulare și datele declarate de pacient ajung la dumneavoastră ca propuneri. Nota confirmată nu se mai modifică, doar se completează.", en: "Scrib AI drafts, form answers and what patients declare reach you as proposals. A confirmed note can't be changed, only amended." } },
            { icon: <FileCheck2 />, title: { ro: "Jurnal de acces", en: "Access log" }, body: { ro: "Cine a deschis fișa, cine a modificat ceva și când. Îl exportați din Rapoarte.", en: "Who opened the record, who changed what, and when. Export it from Reports." } },
            { icon: <EyeOff />, title: { ro: "Schița, anonimizată", en: "Anonymised drafts" }, body: { ro: "Înainte ca transcrierea să ajungă la modelul care scrie schița, numele și datele de identitate ale pacientului sunt eliminate. Dacă acest pas nu reușește, schița nu se generează.", en: "Before the transcript reaches the model that writes the draft, names and identity data are removed. If that step fails, no draft is made." } },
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
        title={{ ro: "Un singur abonament lunar pentru tot cabinetul.", en: "One monthly subscription for the whole practice." }}
        lead={{
          ro: "Fără contract și fără costuri de instalare. Locul medicului titular e inclus în abonament.",
          en: "No contract and no setup fees. The owner-physician seat is included.",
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
            <Bi ro="Comparați planurile" en="Compare plans" />
          </ArrowLink>
          <span className="font-mono text-[13px] text-(--lp-on-dark-muted)">
            <Bi ro="Prețurile nu includ TVA. La plata anuală, două luni sunt gratuite." en="Prices exclude VAT. Pay yearly and get two months free." />
          </span>
        </div>
      </Section>

      <Section chip={{ number: "08", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări frecvente", en: "Frequently asked" }}>
        <FAQ
          items={[
            { q: { ro: "Ce primesc dacă solicit acces la demo?", en: "What do I get if I ask for demo access?" }, a: { ro: "Un link pe e-mail către un cabinet demo, cu pacienți și programări fictive, valabil 14 zile. Îl explorați singur, în ritmul dumneavoastră. Dacă doriți, adăugăm o oră online cu echipa noastră sau, în București, o vizită la cabinet.", en: "An e-mail link to a demo practice with sample patients and appointments, valid for 14 days. You explore it at your own pace. If you want, we add an hour online with our team or, in Bucharest, a visit to your practice." } },
            { q: { ro: "Pune asistentul diagnostice sau recomandă tratamente?", en: "Does the assistant diagnose or recommend treatment?" }, a: { ro: "Nu. Răspunde din datele din fișă și propune acțiuni administrative, cum ar fi programările sau Nota de la medic, pe care le confirmați dumneavoastră. Decizia clinică vă aparține.", en: "No. It answers from the record and proposes administrative actions, such as bookings or a Physician's note, that you confirm. The clinical decision is yours." } },
            { q: { ro: "Unde sunt stocate datele pacienților?", en: "Where is patient data stored?" }, a: { ro: "În Uniunea Europeană, criptate și separate pentru fiecare cabinet. Cabinetul rămâne operatorul datelor, iar NeuralMed le prelucrează în numele lui. Contractul de prelucrare a datelor îl discutăm înainte de abonare.", en: "In the EU, encrypted and separated per practice. The practice remains the data controller and NeuralMed processes the data on its behalf. We discuss the data-processing agreement before you subscribe." } },
            { q: { ro: "Funcționează cu formularele pe care le folosim deja?", en: "Does it work with the forms we already use?" }, a: { ro: "Da. Încărcați formularul ca PDF sau Word, chiar și scanat, iar NeuralMed îl transformă într-un formular editabil. Scrib AI scrie apoi schița direct pe el.", en: "Yes. Upload the form as a PDF or Word file, even a scanned one, and NeuralMed turns it into an editable form. Scrib AI then writes its draft straight onto it." } },
            { q: { ro: "Pot începe fără Scrib AI?", en: "Can I start without Scrib AI?" }, a: { ro: "Da. Planul Starter include agenda, fișa, formularele, documentele, asistentul și aplicația pacientului. Scrib AI este inclus de la Professional, iar Recepția AI la telefon, în Premium.", en: "Yes. Starter includes the agenda, records, forms, documents, the assistant and the patient app. Scrib AI comes with Professional, and the AI phone reception with Premium." } },
            { q: { ro: "Cât durează până pornim?", en: "How long until we're up and running?" }, a: { ro: "Contul, cabinetul și echipa se configurează în aceeași zi, din browser. Pentru Recepția AI (Premium) vă alocăm un număr de telefon; pentru numerele din România, alocarea durează câteva zile lucrătoare. Apoi activați redirecționarea de pe telefonul cabinetului.", en: "The account, the practice and the team are set up the same day, in the browser. For the AI reception (Premium) we allocate a phone number; for Romanian numbers that takes a few working days. Then you turn on forwarding from the practice phone." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Vedeți NeuralMed pe formularele cabinetului dumneavoastră.", en: "See NeuralMed on your own practice forms." }}
        lead={{ ro: "O oră online sau, în București, la cabinetul dumneavoastră. Trimiteți-ne dinainte un formular și îl vedeți completat de Scrib AI.", en: "One hour online or, in Bucharest, at your practice. Send us a form beforehand and watch Scrib AI fill it in." }}
      />
    </MotionRoot>
  );
}
