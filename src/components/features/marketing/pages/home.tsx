"use client";

import * as React from "react";
import {
  CalendarCheck,
  FileCheck2,
  Lock,
  MessageSquareText,
  Mic,
  ScrollText,
  ShieldCheck,
  Sparkles,
} from "lucide-react";

import {
  AlwaysDiagram,
  AskDiagram,
  PaperDiagram,
  ScribeDiagram,
} from "@/components/features/landing/diagrams";
import { ArrowLink, Bi, DiagramFrame } from "@/components/features/landing/primitives";
import { PlatformDiagram } from "../diagrams";
import { MotionRoot } from "../motion";
import {
  CAPTION,
  CTABand,
  FAQ,
  FeatureGrid,
  H3,
  PageHero,
  Quote,
  ScreenshotPlaceholder,
  Section,
  SMALL,
  StatRow,
  StepFlow,
} from "../primitives";

// Home: the whole platform in one scroll — hero + product pillars, a day in
// the life, real screens, trust, references, pricing teaser, FAQ, CTA.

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
      className={`absolute z-2 flex items-center gap-2.5 border border-(--lp-line) bg-(--lp-surface) px-3 py-2 font-mono text-[11px] text-(--lp-ink) shadow-[4px_4px_0_var(--lp-primary)] ${className}`}
    >
      <span className="flex h-6 w-6 items-center justify-center bg-(--lp-primary) text-white [&_svg]:size-3.5">
        {icon}
      </span>
      <Bi ro={ro} en={en} />
    </div>
  );
}

export function HomePage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Platforma NeuralMed", en: "The NeuralMed platform" }}
        title={{
          ro: "Un asistent AI. Tot cabinetul.",
          en: "One AI assistant. The whole practice.",
        }}
        lead={{
          ro: "Recepție care răspunde 24/7, documentație scrisă în timpul consultației, un asistent care știe tot despre pacienții tăi și raportarea pregătită automat. Tu confirmi, tu decizi, tu semnezi.",
          en: "A front desk that answers 24/7, documentation written during the visit, an assistant that knows your patients, and reporting prepared automatically. You confirm, you decide, you sign.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Programează demo" en="Book a demo" />
            </ArrowLink>
            <ArrowLink href="/sign-up" variant="ghost" className="h-13 px-6">
              <Bi ro="Începe gratuit" en="Start free" />
            </ArrowLink>
          </>
        }
        aside={
          <div className="relative pt-6 pr-6">
            <FloatingCard
              className="-top-2 left-4"
              icon={<MessageSquareText />}
              ro="WhatsApp · programare confirmată 22:41"
              en="WhatsApp · booking confirmed 22:41"
            />
            <FloatingCard
              className="right-0 bottom-10"
              icon={<Mic />}
              ro="Scrib · nota e gata de semnat"
              en="Scribe · note ready to sign"
            />
            <ScreenshotPlaceholder
              id="dashboard/overview"
              variant="desktop"
              caption={{
                ro: "Tabloul de bord: agenda zilei, cereri de la recepție, note de confirmat — totul într-un singur ecran.",
                en: "The dashboard: today's agenda, reception requests, notes awaiting your signature — all on one screen.",
              }}
            />
          </div>
        }
      />

      <Section dark className="py-16 md:py-20">
        <StatRow
          items={[
            { value: "24/7", label: { ro: "Recepția răspunde. Noaptea, în weekend, de sărbători.", en: "Reception answers. Nights, weekends, holidays." } },
            { value: "<60 s", label: { ro: "Timp de răspuns pe WhatsApp și telefon.", en: "Response time on WhatsApp and phone." } },
            { value: "5–10 min", label: { ro: "Economisite la fiecare pacient, doar din documentație.", en: "Saved per patient, on documentation alone." } },
            { value: "0", label: { ro: "Note care intră în fișă fără semnătura ta.", en: "Notes entering the record without your signature." } },
          ]}
        />
      </Section>

      <Section
        id="pillars"
        chip={{ number: "02", ro: "Ce face", en: "What it does" }}
        title={{
          ro: "Patru module. O singură fișă a pacientului.",
          en: "Four modules. One patient record.",
        }}
        lead={{
          ro: "Fiecare modul poate lucra singur. Împreună, fac ca informația să circule fără să o mai tastezi de două ori.",
          en: "Each module works on its own. Together, they keep information flowing without you typing it twice.",
        }}
      >
        <div className="mb-14 grid gap-10 lg:grid-cols-[1fr_1fr] lg:items-center">
          <DiagramFrame>
            <PlatformDiagram />
          </DiagramFrame>
          <div className="grid gap-6">
            {[
              { icon: <Mic />, title: { ro: "Scrib AI", en: "Scrib AI" }, body: { ro: "Ascultă consultația și schițează nota pe formularul tău. Tu o confirmi câmp cu câmp.", en: "Listens to the visit and drafts the note on your form. You confirm it field by field." }, href: "/scrib-ai", dgm: <ScribeDiagram /> },
              { icon: <Sparkles />, title: { ro: "Asistent virtual", en: "Virtual assistant" }, body: { ro: "Întreabă-l orice despre pacienți și agendă, scris sau cu voce. Execută după confirmarea ta.", en: "Ask anything about patients and schedule, by text or voice. Acts after your confirmation." }, href: "/asistent-virtual", dgm: <AskDiagram /> },
              { icon: <MessageSquareText />, title: { ro: "Recepție", en: "Reception" }, body: { ro: "Programări, reprogramări, anulări, remindere și follow-up pe WhatsApp și telefon — non-stop.", en: "Booking, rescheduling, cancellations, reminders and follow-ups on WhatsApp and phone — around the clock." }, href: "/receptie", dgm: <AlwaysDiagram /> },
              { icon: <ScrollText />, title: { ro: "Raportare", en: "Reporting" }, body: { ro: "CNAS/SIUI, facturare, bilete de trimitere — pregătite automat, trimise cu confirmarea ta.", en: "CNAS/SIUI, invoicing, referrals — prepared automatically, sent with your confirmation." }, href: "/raportare", dgm: <PaperDiagram /> },
            ].map((m, i) => (
              <a
                key={i}
                href={m.href}
                data-rv
                className="group grid grid-cols-[auto_1fr] items-start gap-5 border border-(--lp-hairline) bg-(--lp-surface) p-5 transition-colors duration-200 hover:border-(--lp-primary) hover:bg-(--lp-panel)"
              >
                <span className="flex h-10 w-10 items-center justify-center bg-(--lp-primary) text-white [&_svg]:size-4">
                  {m.icon}
                </span>
                <span>
                  <span className={`${H3} mb-1 flex items-center gap-2`}>
                    <Bi {...m.title} />
                    <span className="font-mono text-sm text-(--lp-primary) opacity-0 transition-all duration-200 group-hover:translate-x-1 group-hover:opacity-100">→</span>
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
          ro: "De la prima programare la ultimul follow-up — fără să ridici telefonul.",
          en: "From the first booking to the last follow-up — without picking up the phone.",
        }}
        className="bg-(--lp-panel)"
      >
        <StepFlow
          steps={[
            { title: { ro: "08:00 — Pacientul scrie pe WhatsApp", en: "08:00 — The patient writes on WhatsApp" }, body: { ro: "Recepția îl identifică, îi propune primul loc liber la medicul potrivit și confirmă. Agenda ta se actualizează singură.", en: "Reception identifies them, offers the first free slot with the right doctor and confirms. Your agenda updates itself." } },
            { title: { ro: "09:15 — Consultația, scrisă în timp real", en: "09:15 — The visit, written in real time" }, body: { ro: "Scrib AI ascultă cu consimțământ afișat și schițează anamneza, examenul, diagnosticul și planul. Tu semnezi între pacienți.", en: "Scrib AI listens with consent displayed and drafts history, exam, diagnosis and plan. You sign between patients." } },
            { title: { ro: "12:00 — „Pregătește rețeta doamnei Popescu”", en: "12:00 — “Prepare Mrs. Popescu's prescription”" }, body: { ro: "Asistentul virtual completează documentele din fișă. Le verifici, le semnezi, pleacă la pacient.", en: "The virtual assistant fills documents from the record. You check, sign, and they go to the patient." } },
            { title: { ro: "17:00 — Raportarea zilei, gata", en: "17:00 — The day's reporting, done" }, body: { ro: "Serviciile raportate, facturile pregătite. Un click de confirmare.", en: "Services reported, invoices prepared. One click to confirm." } },
            { title: { ro: "20:00 — Follow-up automat", en: "20:00 — Automatic follow-up" }, body: { ro: "Pacienții primesc sumarul pe înțelesul lor și reminder pentru controlul următor. Nimeni nu se pierde pe drum.", en: "Patients receive a plain-language summary and a reminder for the next check-up. No one falls through." } },
          ]}
          aside={
            <div className="grid grid-cols-2 items-end gap-6">
              <ScreenshotPlaceholder
                id="reception/whatsapp-thread"
                variant="phone"
                caption={{ ro: "Conversația de programare, așa cum o vede pacientul.", en: "The booking conversation, as the patient sees it." }}
              />
              <ScreenshotPlaceholder
                id="scribe/live-session"
                variant="tablet"
                caption={{ ro: "Sesiunea Scrib pe tableta din cabinet.", en: "The Scrib session on the exam-room tablet." }}
              />
            </div>
          }
        />
      </Section>

      <Section
        id="screens"
        chip={{ number: "04", ro: "Ecranele", en: "The screens" }}
        title={{ ro: "Construit pentru cabinet, nu pentru IT.", en: "Built for the practice, not for IT." }}
        lead={{
          ro: "Fără instalare, fără training de o săptămână. Deschizi browserul, inviți medicii, recepția pornește.",
          en: "No installation, no week-long training. Open the browser, invite the doctors, reception starts.",
        }}
      >
        <div className="grid gap-8 md:grid-cols-3">
          <ScreenshotPlaceholder id="patients/record" caption={{ ro: "Fișa pacientului: istoric, alergii, documente, declarații — pe file, nu pe pagini.", en: "The patient record: history, allergies, documents, declarations — in tabs, not pages." }} />
          <ScreenshotPlaceholder id="schedule/agenda" caption={{ ro: "Agenda: pe medic, pe zi, cu cererile recepției în așteptare.", en: "The agenda: per doctor, per day, with pending reception requests." }} />
          <ScreenshotPlaceholder id="reception/inbox" caption={{ ro: "Inbox-ul recepției: tot ce a făcut asistentul, tot ce așteaptă un om.", en: "The reception inbox: everything the assistant did, everything waiting for a human." }} />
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
            { icon: <ShieldCheck />, title: { ro: "GDPR, nativ", en: "GDPR, native" }, body: { ro: "Consimțământ înregistrat per pacient, date stocate în UE, drept de ștergere onorat.", en: "Consent recorded per patient, data stored in the EU, right to erasure honoured." } },
            { icon: <Lock />, title: { ro: "Nimic fără semnătură", en: "Nothing without a signature" }, body: { ro: "Niciun document nu intră în fișă și niciun mesaj nu pleacă fără confirmarea ta explicită.", en: "No document enters the record and no message leaves without your explicit confirmation." } },
            { icon: <FileCheck2 />, title: { ro: "Audit complet", en: "Full audit trail" }, body: { ro: "Cine a văzut, cine a schimbat, când. Pentru fiecare fișă și fiecare acțiune a asistentului.", en: "Who viewed, who changed, when. For every record and every assistant action." } },
            { icon: <CalendarCheck />, title: { ro: "Se prezintă ca asistent", en: "Introduces itself as an assistant" }, body: { ro: "Pacienții știu mereu că vorbesc cu un asistent automat. Urgențele ajung imediat la un om.", en: "Patients always know they are talking to an automated assistant. Emergencies reach a human at once." } },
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

      <Section dark chip={{ number: "07", ro: "Prețuri", en: "Pricing" }} title={{ ro: "Mai puțin decât o zi de recepție pe lună.", en: "Less than one day of front-desk pay per month." }}>
        <div className="grid gap-px border border-[#3d3b3b] bg-[#3d3b3b] md:grid-cols-3">
          {[
            ["Start", "€149", { ro: "Cabinet individual", en: "Solo practice" }],
            ["Cabinet", "€349", { ro: "Cel mai ales", en: "Most popular" }],
            ["Clinică", "€599", { ro: "Mai mulți medici", en: "Multi-doctor" }],
          ].map(([t, p, b], i) => (
            <div key={i} data-rv className="bg-ink p-7">
              <div className={CAPTION}>{t as string}</div>
              <div className="mt-2 font-sans text-4xl font-semibold text-white">
                {p as string}
                <span className="text-base font-normal text-(--lp-faint)"><Bi ro=" /lună" en=" /mo" /></span>
              </div>
              <p className={`${SMALL} mt-2 text-(--lp-faint)`}>
                <Bi {...(b as { ro: string; en: string })} />
              </p>
            </div>
          ))}
        </div>
        <div data-rv className="mt-8">
          <ArrowLink href="/pricing" variant="light" className="px-6 py-3">
            <Bi ro="Vezi toate planurile" en="See all plans" />
          </ArrowLink>
        </div>
      </Section>

      <Section chip={{ number: "08", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări frecvente", en: "Frequently asked" }}>
        <FAQ
          items={[
            { q: { ro: "Pune asistentul diagnostice sau recomandă tratamente?", en: "Does the assistant diagnose or recommend treatment?" }, a: { ro: "Nu. Schițează, caută, pregătește și execută administrativ. Orice decizie clinică și orice document semnat rămân ale medicului.", en: "No. It drafts, searches, prepares and executes administrative work. Every clinical decision and every signed document remains the physician's." } },
            { q: { ro: "Cât durează până pornim?", en: "How long until we're up and running?" }, a: { ro: "Un cabinet individual pornește în aceeași zi: cont, număr de telefon/WhatsApp, formularele tale. Clinicile cu mai mulți medici — de obicei o săptămână, cu migrarea datelor.", en: "A solo practice starts the same day: account, phone/WhatsApp number, your forms. Multi-doctor clinics usually take a week, including data migration." } },
            { q: { ro: "Unde sunt stocate datele pacienților?", en: "Where is patient data stored?" }, a: { ro: "În Uniunea Europeană, criptate, cu acces separat pe cabinet. Audio-ul consultației nu se păstrează fără consimțământ explicit.", en: "In the European Union, encrypted, with per-practice isolation. Visit audio is not kept without explicit consent." } },
            { q: { ro: "Funcționează cu formularele pe care le folosim deja?", en: "Does it work with the forms we already use?" }, a: { ro: "Da. Îți încărcăm formularele existente — consimțăminte, anamneze, scrisori — și Scrib AI scrie direct pe ele.", en: "Yes. We load your existing forms — consents, intake, letters — and Scrib AI writes straight onto them." } },
            { q: { ro: "Pot folosi doar un modul?", en: "Can I use just one module?" }, a: { ro: "Da. Multe cabinete pornesc cu Recepția sau cu Scrib AI și adaugă restul când simt nevoia.", en: "Yes. Many practices start with Reception or Scrib AI and add the rest when they feel the need." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Vezi NeuralMed pe formularele cabinetului tău.", en: "See NeuralMed on your own practice forms." }}
        lead={{ ro: "30 de minute, fără obligații. Îți arătăm recepția, scribul și asistentul pe un caz real de-al tău.", en: "30 minutes, no strings. We show you reception, the scribe and the assistant on one of your real cases." }}
      />
    </MotionRoot>
  );
}
