"use client";

import * as React from "react";
import {
  BellRing,
  CalendarDays,
  ClipboardList,
  FileText,
  Home,
  MessageCircle,
  UserRound,
  Users,
} from "lucide-react";

import { ArrowLink, Bi } from "@/components/features/landing/primitives";
import { MotionRoot } from "../motion";
import {
  CAPTION,
  CTABand,
  FAQ,
  FeatureGrid,
  H3,
  PageHero,
  Section,
  SMALL,
} from "../primitives";

// Pacienți: the Portalul pacientului (src/app/(patient)/portal, Etapa 2).
// Live only where PATIENT_ACCOUNTS_ENABLED=1. There are no captures of the
// portal yet (they need the demo "Pacient" persona, #95), so the hero shows a
// labelled sketch built from the portal's real sections and tab names
// (PortalShell TABS) instead of a fake screenshot.
// Evidence: docs/marketing/texte-landing.md §5.

function PortalSketch() {
  const tabs = [
    { icon: <Home />, ro: "Acasă", en: "Home", active: true },
    { icon: <CalendarDays />, ro: "Programări", en: "Appointments" },
    { icon: <MessageCircle />, ro: "Mesaje", en: "Messages" },
    { icon: <UserRound />, ro: "Profil", en: "Profile" },
  ];
  return (
    <figure data-pop className="mx-auto w-full max-w-80">
      <div className="rounded-[32px] border-2 border-(--lp-line) bg-(--lp-surface) p-2.5 shadow-[6px_6px_0_var(--lp-primary)]">
        <div aria-hidden className="mx-auto mb-3 h-1.5 w-16 rounded-full bg-(--lp-line)" />
        <div className="grid gap-3 px-2 pb-3">
          <div className={`${SMALL} font-semibold text-(--lp-ink)`}>
            <Bi ro="Bună, Maria" en="Hello, Maria" />
          </div>
          <div className="border border-(--lp-line) p-3">
            <div className="font-mono text-xs uppercase tracking-[0.06em] text-(--lp-muted)">
              <Bi ro="Următoarea programare" en="Next appointment" />
            </div>
            <div className="mt-1 font-sans text-base font-semibold text-(--lp-ink)">
              <Bi ro="Joi, 18:00 · dr. Ionescu" en="Thu, 6 pm · Dr. Ionescu" />
            </div>
            <div className="mt-3 grid grid-cols-3 gap-1.5 font-mono text-[11px] uppercase">
              <span className="bg-(--lp-primary) py-1.5 text-center text-white">
                <Bi ro="Confirm" en="Confirm" />
              </span>
              <span className="border border-(--lp-line) py-1.5 text-center text-(--lp-ink)">
                <Bi ro="Mut" en="Move" />
              </span>
              <span className="border border-(--lp-line) py-1.5 text-center text-(--lp-ink)">
                <Bi ro="Anulez" en="Cancel" />
              </span>
            </div>
          </div>
          <div className="flex items-center gap-2.5 border border-(--lp-hairline) bg-(--lp-panel) p-3 font-mono text-[13px] text-(--lp-ink)">
            <ClipboardList aria-hidden className="size-4 shrink-0 text-(--lp-primary)" />
            <Bi ro="De completat: chestionarul dinaintea vizitei" en="To fill in: the pre-visit questionnaire" />
          </div>
          <div className="flex items-center gap-2.5 border border-(--lp-hairline) bg-(--lp-panel) p-3 font-mono text-[13px] text-(--lp-ink)">
            <FileText aria-hidden className="size-4 shrink-0 text-(--lp-primary)" />
            <Bi ro="Fișa: sumarul vizitei, rețeta, analizele" en="Record: visit summary, prescription, labs" />
          </div>
        </div>
        <div className="grid grid-cols-4 border-t border-(--lp-hairline) pt-2">
          {tabs.map((t) => (
            <span
              key={t.ro}
              className={`flex flex-col items-center gap-1 py-1 font-mono text-[11px] [&_svg]:size-4 ${
                t.active ? "text-(--lp-primary)" : "text-(--lp-muted)"
              }`}
            >
              <span aria-hidden>{t.icon}</span>
              <Bi ro={t.ro} en={t.en} />
            </span>
          ))}
        </div>
      </div>
      <figcaption className={`${CAPTION} mt-5 text-center`}>
        <Bi
          ro="Schiță: ecranul de start al aplicației pacientului, cu filele ei reale."
          en="Sketch: the patient app's start screen, with its real tabs."
        />
      </figcaption>
    </figure>
  );
}

export function PatientsPage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Pacienți", en: "Patients" }}
        title={{ ro: "Pacientul tău are aplicația lui.", en: "Your patients get their own app." }}
        lead={{
          ro: "Fiecare pacient primește automat un cont NeuralMed, cu intrare pe cod trimis pe email, fără parolă. De pe telefon își vede programările la toate cabinetele, completează formularele înaintea vizitei și găsește în fișă rezultatele confirmate de tine.",
          en: "Every patient automatically gets a NeuralMed account, signing in with a code sent by e-mail, no password. From their phone they see their appointments at every practice, fill in forms before the visit and find the results you confirmed in their record.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Programează demo" en="Book a demo" />
            </ArrowLink>
            <ArrowLink href="/receptie" variant="ghost" className="h-13 px-6">
              <Bi ro="Vezi recepția" en="See the reception" />
            </ArrowLink>
          </>
        }
        aside={<PortalSketch />}
      />

      <Section
        id="appointments"
        chip={{ number: "02", ro: "Programări", en: "Appointments" }}
        title={{ ro: "Confirm. Mut. Anulez. Programare nouă.", en: "Confirm. Move. Cancel. Book." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          items={[
            { icon: <CalendarDays />, title: { ro: "Toate programările", en: "Every appointment" }, body: { ro: "Programările de la toate cabinetele unde e pacient, într-o singură listă.", en: "Appointments at every practice they belong to, in one list." } },
            { icon: <BellRing />, title: { ro: "Confirm / Mut / Anulez", en: "Confirm / Move / Cancel" }, body: { ro: "Din aplicație sau direct din emailul de memento, până la termenul ales de cabinet.", en: "From the app or straight from the reminder e-mail, up to the practice's deadline." } },
            { icon: <ClipboardList />, title: { ro: "Programare nouă", en: "New booking" }, body: { ro: "Pentru tipurile de vizită pe care cabinetul le permite online, cu orele libere reale.", en: "For the visit types the practice allows online, with the real free slots." } },
          ]}
        />
      </Section>

      <Section
        id="record"
        chip={{ number: "03", ro: "Formulare și fișă", en: "Forms and record" }}
        title={{ ro: "Formularele de acasă. Fișa, fără date clinice în email.", en: "Forms from home. The record, with no clinical data by e-mail." }}
      >
        <div className="grid gap-6 md:grid-cols-2">
          <div data-rv className="border border-(--lp-hairline) bg-(--lp-surface) p-7">
            <h3 className={`${H3} mb-3`}>
              <Bi ro="Înaintea vizitei" en="Before the visit" />
            </h3>
            <p className={`${SMALL} text-(--lp-soft)`}>
              <Bi
                ro="Chestionarul, consimțămintele și declarațiile de completat apar lângă programare. Ce completează pacientul ajunge la cabinet ca propunere, pe care medicul sau recepția o acceptă în fișă."
                en="The questionnaire, consents and declarations to fill in appear beside the appointment. What the patient enters reaches the practice as a proposal, which the physician or front desk accepts into the record."
              />
            </p>
          </div>
          <div data-rv className="border border-(--lp-hairline) bg-(--lp-surface) p-7">
            <h3 className={`${H3} mb-3`}>
              <Bi ro="După vizită" en="After the visit" />
            </h3>
            <p className={`${SMALL} text-(--lp-soft)`}>
              <Bi
                ro="Sumarul vizitei pe înțelesul lui, rețetele (PDF), documentele, analizele confirmate de medic, Nota de la medic și chestionarul de follow-up, când îl ceri. Emailul spune doar „Aveți un document nou”; conținutul se vede numai în aplicație."
                en="A plain-language visit summary, prescriptions (PDF), documents, labs confirmed by the physician, the Physician's note and the follow-up questionnaire when you ask for one. The e-mail only says “You have a new document”; the content is visible only in the app."
              />
            </p>
          </div>
        </div>
      </Section>

      <Section
        id="messages"
        chip={{ number: "04", ro: "Mesaje și familie", en: "Messages and family" }}
        title={{ ro: "Întrebările administrative, la recepție. Și cei din grija lui.", en: "Admin questions go to the front desk. And the people in their care." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          items={[
            { icon: <MessageCircle />, title: { ro: "Mesaje cu recepția", en: "Messages with the front desk" }, body: { ro: "Un fir cu fiecare cabinet, pentru programări și întrebări administrative. Mesajele le vede recepția, nu personalul clinic.", en: "One thread per practice, for bookings and admin questions. The front desk sees them, not the clinical staff." } },
            { icon: <Users />, title: { ro: "Persoane în grijă", en: "People in their care" }, body: { ro: "Un singur cont pentru el și pentru copii sau părinți. Formularele unui minor se completează în numele copilului, de Aparținător.", en: "One account for them and their children or parents. A minor's forms are filled in on the child's behalf, by the Guardian." } },
            { icon: <BellRing />, title: { ro: "Se instalează ca o aplicație", en: "Installs like an app" }, body: { ro: "Se adaugă pe ecranul principal din browser, fără magazin de aplicații, cu notificări pentru programări, documente și mesaje.", en: "Added to the home screen from the browser, no app store, with notifications for appointments, documents and messages." } },
          ]}
        />
        <div data-rv className="mt-6 border border-(--lp-line) bg-(--lp-surface) p-5 font-mono text-[13px] leading-relaxed text-(--lp-ink)">
          <Bi
            ro="Banner permanent în Mesaje: „Doar pentru programări și întrebări administrative. Nu scrieți simptome sau întrebări medicale. Pentru urgențe sunați la 112.”"
            en="Permanent banner in Messages: “Only for appointments and administrative questions. Do not write symptoms or medical questions. In an emergency, call 112.”"
          />
        </div>
      </Section>

      <Section chip={{ number: "05", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări frecvente", en: "Frequently asked" }}>
        <FAQ
          items={[
            { q: { ro: "Trebuie să-și facă pacientul cont?", en: "Does the patient need to sign up?" }, a: { ro: "Nu. Contul se creează automat când îl înregistrezi cu email. Intră cu un cod primit pe email.", en: "No. The account is created automatically when you register them with an e-mail. They sign in with a code sent by e-mail." } },
            { q: { ro: "Ce vede pacientul din fișa lui?", en: "What does the patient see of their record?" }, a: { ro: "Sumarul vizitei, rețetele, documentele, analizele confirmate și Nota de la medic. Notele tale clinice rămân la tine.", en: "The visit summary, prescriptions, documents, confirmed labs and the Physician's note. Your clinical notes stay with you." } },
            { q: { ro: "Ce poate opri pacientul?", en: "What can the patient turn off?" }, a: { ro: "Notificările pe telefon și emailul de rechemare. Emailurile despre programări și documente noi pleacă mereu.", en: "Phone notifications and the recall e-mail. Appointment and new-document e-mails always go out." } },
            { q: { ro: "Și pacientul fără email?", en: "And patients without e-mail?" }, a: { ro: "Poate primi totul prin contul Aparținătorului. Altfel e marcat „Fără email”, iar programările lui se fac la telefon.", en: "They can get everything through the Guardian's account. Otherwise they're marked “No e-mail” and book by phone." } },
            { q: { ro: "E inclusă în toate planurile?", en: "Is it in every plan?" }, a: { ro: "Da, aplicația pacientului e în Starter, Professional și Premium.", en: "Yes, the patient app is in Starter, Professional and Premium." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Vezi aplicația pacientului într-un demo.", en: "See the patient app in a demo." }}
        lead={{ ro: "Îți arătăm programarea, formularele și fișa, așa cum le vede pacientul pe telefon.", en: "We show you booking, forms and the record, as the patient sees them on their phone." }}
      />
    </MotionRoot>
  );
}
