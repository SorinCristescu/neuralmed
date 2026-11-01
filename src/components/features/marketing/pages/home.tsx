"use client";

import * as React from "react";
import {
  CalendarCheck,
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
      ro: "Înregistrezi consultația cu acordul pacientului. După vizită, schița notei e pe formularul cabinetului, cu citatul din transcriere lângă fiecare câmp. O confirmi câmp cu câmp și pleci acasă cu notele terminate.",
      en: "Record the visit with the patient's consent. Afterwards the draft note is on your practice's form, with the transcript quote beside every field. You confirm it field by field and go home with your notes done.",
    },
    href: "/scrib-ai",
  },
  {
    part: "asist",
    icon: <Sparkles />,
    title: { ro: "Asistentul medicului", en: "The physician's assistant" },
    body: {
      ro: "Îl întrebi, scris sau cu voce, ce ai azi în program sau ce medicație, alergii și analize are un pacient. Răspunde din fișă, fără să cauți prin tab-uri. Programează, mută sau anulează doar după ce confirmi.",
      en: "Ask it, by text or voice, what is on today or what medication, allergies and labs a patient has. It answers from the record, so you don't dig through tabs. It books, moves or cancels only after you confirm.",
    },
    href: "/asistent-virtual",
  },
  {
    part: "pac",
    icon: <Smartphone />,
    title: { ro: "Pacienții", en: "Patients" },
    body: {
      ro: "Primesc confirmarea și mementoul pe email și își confirmă, mută sau anulează programarea fără să sune. Formularele le completează înainte, pe telefon sau pe tableta din recepție. Aplicația pacientului vine în curând.",
      en: "They get the confirmation and reminder by e-mail and confirm, move or cancel without calling. They fill in forms beforehand, on their phone or on the reception tablet. The patient app is coming soon.",
    },
    href: "/pacienti",
  },
  {
    part: "rec",
    icon: <PhoneCall />,
    tier: { ro: "Premium · În curând", en: "Premium · Coming soon" },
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
        chip={{ number: "01", ro: "Pentru cabinete medicale private", en: "For private medical practices" }}
        title={{
          ro: "Mai puțin timp pe documentație. Mai mult timp cu pacientul.",
          en: "Less time on documentation. More time with the patient.",
        }}
        lead={{
          ro: "Înregistrezi consultația, iar Scrib AI scrie nota pe formularul cabinetului tău, în română. O confirmi câmp cu câmp, între pacienți, nu seara acasă. Agenda, fișa pacientului și asistentul medicului sunt în aceeași platformă.",
          en: "Record the visit and Scrib AI writes the note on your practice's own form, in Romanian. You confirm it field by field between patients, not at home in the evening. The agenda, patient records and the physician's assistant live in one platform.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Cere acces la demo" en="Get demo access" />
            </ArrowLink>
            <ArrowLink href="/sign-up" variant="ghost" className="h-13 px-6">
              <Bi ro="Creează contul cabinetului" en="Create your practice account" />
            </ArrowLink>
            <p className="basis-full pt-1 font-mono text-[13px] text-(--lp-muted)">
              <Bi
                ro="Linkul către cabinetul demo vine pe email și e valabil 14 zile. O oră online cu echipa, doar dacă vrei."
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
            { value: "0", label: { ro: "note care intră în fișă fără confirmarea ta", en: "notes that enter the record without your confirmation" } },
            { value: "24 h", label: { ro: "înaintea vizitei, pacientul primește mementoul și își confirmă prezența din email", en: "before the visit, the patient gets the reminder and confirms from the e-mail" } },
            { value: "€0", label: { ro: "pentru asistente, recepție și administratori: plătești doar locurile de medic", en: "for assistants, front desk and admins: you pay only for physician seats" } },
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
          ro: "Fiecare parte scrie în aceeași fișă. Ce vine din afara cabinetului, de la formulare la datele declarate de pacient, ajunge la tine ca propunere, nu direct în fișă.",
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
          ro: "De la mementoul de dimineață la ultima notă confirmată.",
          en: "From the morning reminder to the last confirmed note.",
        }}
        className="bg-(--lp-panel)"
      >
        <StepFlow
          steps={[
            { title: { ro: "07:40 — Pacientul își confirmă prezența", en: "07:40 — The patient confirms" }, body: { ro: "Mementoul de ieri l-a dus la pagina programării: Confirm prezența, Mut sau Anulez. Un click, iar agenda ta se actualizează.", en: "Yesterday's reminder took them to the appointment page: Confirm, Move or Cancel. One click and your agenda updates." } },
            { title: { ro: "08:50 — Formularele, completate dinainte", en: "08:50 — Forms, filled in beforehand" }, body: { ro: "Mementoul i-a adus și formularele care lipseau. Ce n-a completat acasă, completează pe tableta din recepție. Răspunsurile ajung la tine ca propuneri.", en: "The reminder also brought the forms still missing. What they didn't fill in at home, they fill in on the reception tablet. The answers reach you as proposals." } },
            { title: { ro: "09:15 — Consultația, înregistrată", en: "09:15 — The visit, recorded" }, body: { ro: "Pacientul și-a dat acordul o singură dată, la cabinet sau pe tabletă. Pornești înregistrarea și vorbești cu pacientul, nu cu ecranul.", en: "The patient consented once, at the desk or on the tablet. You start recording and talk to the patient, not the screen." } },
            { title: { ro: "09:40 — Schița, între pacienți", en: "09:40 — The draft, between patients" }, body: { ro: "După vizită, schița notei e în coada ta: anamneză, examen, diagnostic și plan, pe formularul tău, cu sursa fiecărui câmp. Confirmi, corectezi sau respingi.", en: "After the visit the draft note is in your queue: history, exam, diagnosis and plan, on your form, with each field's source. Confirm, correct or reject." } },
            { title: { ro: "12:00 — „Ce arată analizele doamnei Popescu?”", en: "12:00 — “What do Mrs. Popescu's labs show?”" }, body: { ro: "Asistentul îți arată rezultatele din fișă, cu data fiecăruia. Îi ceri un control peste trei luni: îți propune ora și o programează după ce confirmi.", en: "The assistant shows the results in the record, each with its date. Ask for a check-up in three months: it proposes the time and books it once you confirm." } },
            { title: { ro: "18:00 — Ziua se închide la cabinet", en: "18:00 — The day ends at the practice" }, body: { ro: "Ecranul Azi îți arată schițele rămase. Le confirmi înainte să pleci și nu iei nimic acasă.", en: "The Today screen shows the drafts still open. You confirm them before you leave and take nothing home." } },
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
          <ProductShot shot="programari/calendarul" alt="Calendarul programărilor pe zi, pe medic." caption={{ ro: "Agenda pe medic: fiecare programare, cu starea ei și canalul prin care a venit.", en: "The agenda per doctor: every appointment, with its status and the channel it came through." }} />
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
            { icon: <ShieldCheck />, title: { ro: "GDPR din arhitectură", en: "GDPR by design" }, body: { ro: "Consimțământul se înregistrează per pacient. Datele sunt găzduite în UE. Notele unui medic nu le vede nici administratorul cabinetului.", en: "Consent is recorded per patient. Data is hosted in the EU. A physician's notes stay hidden even from the practice admin." } },
            { icon: <Lock />, title: { ro: "Nimic în fișă fără tine", en: "Nothing enters the record without you" }, body: { ro: "Schițele Scrib AI, răspunsurile la formulare și datele declarate de pacient ajung la tine ca propuneri. Nota confirmată nu se mai modifică, doar se completează.", en: "Scrib AI drafts, form answers and what patients declare reach you as proposals. A confirmed note can't be changed, only amended." } },
            { icon: <FileCheck2 />, title: { ro: "Jurnal de acces", en: "Access log" }, body: { ro: "Cine a deschis fișa, cine a schimbat ce și când. Îl exporți din Rapoarte.", en: "Who opened the record, who changed what, and when. Export it from Reports." } },
            { icon: <EyeOff />, title: { ro: "Schița, anonimizată", en: "Anonymised drafts" }, body: { ro: "Înainte ca transcrierea să ajungă la modelul care scrie schița, numele și datele de identitate sunt eliminate. Dacă pasul ăsta nu reușește, schița nu se face.", en: "Before the transcript reaches the model that writes the draft, names and identity data are removed. If that step fails, no draft is made." } },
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
            { q: { ro: "Ce primesc dacă cer acces la demo?", en: "What do I get if I ask for demo access?" }, a: { ro: "Un link pe email către un cabinet demo cu pacienți și programări fictive, valabil 14 zile. Îl explorezi singur. Dacă vrei, adăugăm o oră online cu echipa sau, în București, o vizită la cabinet.", en: "An e-mail link to a demo practice with sample patients and appointments, valid for 14 days. You explore it on your own. If you want, we add an hour online with the team or, in Bucharest, a visit to your practice." } },
            { q: { ro: "Pune asistentul diagnostice sau recomandă tratamente?", en: "Does the assistant diagnose or recommend treatment?" }, a: { ro: "Nu. Răspunde din datele din fișă și propune acțiuni administrative, ca programările, pe care le confirmi tu. Decizia clinică e a ta.", en: "No. It answers from the record and proposes administrative actions, such as bookings, that you confirm. The clinical decision is yours." } },
            { q: { ro: "Unde sunt stocate datele pacienților?", en: "Where is patient data stored?" }, a: { ro: "În UE, criptate și separate pe cabinet. Cabinetul rămâne operatorul datelor, iar NeuralMed le prelucrează în numele lui. Contractul de prelucrare a datelor îl discutăm înainte de abonare.", en: "In the EU, encrypted and separated per practice. The practice remains the data controller and NeuralMed processes the data on its behalf. We discuss the data-processing agreement before you subscribe." } },
            { q: { ro: "Funcționează cu formularele pe care le folosim deja?", en: "Does it work with the forms we already use?" }, a: { ro: "Da. Încarci formularul ca PDF sau Word, chiar și scanat, iar NeuralMed îl transformă într-un formular editabil. Scrib AI scrie apoi schița pe el.", en: "Yes. Upload the form as a PDF or Word file, even a scanned one, and NeuralMed turns it into an editable form. Scrib AI then writes its draft on it." } },
            { q: { ro: "Pot începe fără Scrib AI?", en: "Can I start without Scrib AI?" }, a: { ro: "Da. Starter are agenda, fișa, formularele, documentele și asistentul medicului. Scrib AI vine cu Professional.", en: "Yes. Starter has the agenda, records, forms, documents and the physician's assistant. Scrib AI comes with Professional." } },
            { q: { ro: "Cât durează până pornim?", en: "How long until we're up and running?" }, a: { ro: "Pornești în aceeași zi. Contul, cabinetul, echipa, programul și serviciile se configurează din browser, pas cu pas.", en: "You start the same day. The account, practice, team, schedule and services are set up in the browser, step by step." } },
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
