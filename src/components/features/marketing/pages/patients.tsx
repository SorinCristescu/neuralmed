"use client";

import * as React from "react";
import {
  BellRing,
  CalendarDays,
  ClipboardList,
  MessageCircle,
  Users,
} from "lucide-react";

import { ArrowLink, Bi } from "@/components/features/landing/primitives";
import { PatientPhone } from "../illustrations/patient-phone";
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
// labelled, animated sketch on the portal's real tab names (PatientPhone)
// instead of a fake screenshot.
// Evidence: docs/marketing/texte-landing.md §5.

export function PatientsPage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Pacienți", en: "Patients" }}
        title={{ ro: "Pacienții dumneavoastră au aplicația lor.", en: "Your patients get their own app." }}
        lead={{
          ro: "Fiecare pacient primește automat un cont NeuralMed, în care intră cu un cod primit pe e-mail, fără parolă. De pe telefon își vede programările de la toate cabinetele, completează formularele înaintea vizitei și găsește în fișă rezultatele confirmate de dumneavoastră.",
          en: "Every patient automatically gets a NeuralMed account, signing in with a code sent by e-mail, no password. From their phone they see their appointments at every practice, fill in forms before the visit and find the results you confirmed in their record.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Solicitați acces la demo" en="Get demo access" />
            </ArrowLink>
            <ArrowLink href="/receptie" variant="ghost" className="h-13 px-6">
              <Bi ro="Vedeți recepția" en="See the reception" />
            </ArrowLink>
          </>
        }
        aside={
          <figure className="mx-auto w-full max-w-80">
            <PatientPhone />
            <figcaption className={`${CAPTION} mt-5 text-center`}>
              <Bi
                ro="Schiță animată: contul pacientului, cu filele reale ale aplicației."
                en="Animated sketch: the patient account, with the app's real tabs."
              />
            </figcaption>
          </figure>
        }
      />

      <Section
        id="appointments"
        chip={{ number: "02", ro: "Programări", en: "Appointments" }}
        title={{ ro: "Confirm. Mut. Anulez. Programare nouă.", en: "Confirm. Move. Cancel. Book." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          items={[
            { icon: <CalendarDays />, title: { ro: "Toate programările", en: "Every appointment" }, body: { ro: "Programările de la toate cabinetele unde este pacient, într-o singură listă.", en: "Appointments at every practice they belong to, in one list." } },
            { icon: <BellRing />, title: { ro: "Confirm / Mut / Anulez", en: "Confirm / Move / Cancel" }, body: { ro: "Din aplicație sau direct din e-mailul de memento, până la termenul ales de cabinet.", en: "From the app or straight from the reminder e-mail, up to the practice's deadline." } },
            { icon: <ClipboardList />, title: { ro: "Programare nouă", en: "New booking" }, body: { ro: "Pentru tipurile de vizită pe care cabinetul le permite online, cu orele libere reale.", en: "For the visit types the practice allows online, with the real free slots." } },
          ]}
        />
      </Section>

      <Section
        id="record"
        chip={{ number: "03", ro: "Formulare și fișă", en: "Forms and record" }}
        title={{ ro: "Formularele, completate de acasă. Fișa, fără date clinice în e-mail.", en: "Forms from home. The record, with no clinical data by e-mail." }}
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
                ro="Sumarul vizitei pe înțelesul lui, rețetele (PDF), documentele, analizele confirmate de medic, Nota de la medic și chestionarul de follow-up, atunci când îl cereți. E-mailul spune doar „Aveți un document nou”; conținutul se vede numai în aplicație."
                en="A plain-language visit summary, prescriptions (PDF), documents, labs confirmed by the physician, the Physician's note and the follow-up questionnaire when you ask for one. The e-mail only says “You have a new document”; the content is visible only in the app."
              />
            </p>
          </div>
        </div>
      </Section>

      <Section
        id="messages"
        chip={{ number: "04", ro: "Mesaje și familie", en: "Messages and family" }}
        title={{ ro: "Întrebările administrative ajung la recepție. Și persoanele din grija lui.", en: "Admin questions go to the front desk. And the people in their care." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          items={[
            { icon: <MessageCircle />, title: { ro: "Mesaje cu recepția", en: "Messages with the front desk" }, body: { ro: "Un fir cu fiecare cabinet, pentru programări și întrebări administrative. Mesajele le vede recepția, nu personalul clinic.", en: "One thread per practice, for bookings and admin questions. The front desk sees them, not the clinical staff." } },
            { icon: <Users />, title: { ro: "Persoane în grijă", en: "People in their care" }, body: { ro: "Un singur cont pentru el și pentru copiii sau părinții lui. Formularele unui minor le completează Aparținătorul, în numele copilului.", en: "One account for them and their children or parents. A minor's forms are filled in on the child's behalf, by the Guardian." } },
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
            { q: { ro: "Trebuie să-și facă pacientul cont?", en: "Does the patient need to sign up?" }, a: { ro: "Nu. Contul se creează automat când îl înregistrați cu adresa de e-mail. Pacientul intră cu un cod primit pe e-mail.", en: "No. The account is created automatically when you register them with an e-mail. They sign in with a code sent by e-mail." } },
            { q: { ro: "Ce vede pacientul din fișa lui?", en: "What does the patient see of their record?" }, a: { ro: "Sumarul vizitei, rețetele, documentele, analizele confirmate și Nota de la medic. Notele clinice rămân doar la dumneavoastră.", en: "The visit summary, prescriptions, documents, confirmed labs and the Physician's note. Your clinical notes stay with you." } },
            { q: { ro: "Ce poate opri pacientul?", en: "What can the patient turn off?" }, a: { ro: "Notificările pe telefon și e-mailul de rechemare. E-mailurile despre programări și documente noi pleacă mereu.", en: "Phone notifications and the recall e-mail. Appointment and new-document e-mails always go out." } },
            { q: { ro: "Și pacientul fără e-mail?", en: "And patients without e-mail?" }, a: { ro: "Poate primi totul prin contul Aparținătorului. Altfel este marcat „Fără email”, iar programările lui se fac la telefon.", en: "They can get everything through the Guardian's account. Otherwise they're marked “No e-mail” and book by phone." } },
            { q: { ro: "Este inclusă în toate planurile?", en: "Is it in every plan?" }, a: { ro: "Da, aplicația pacientului este inclusă în Starter, Professional și Premium.", en: "Yes, the patient app is in Starter, Professional and Premium." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Vedeți aplicația pacientului într-un demo.", en: "See the patient app in a demo." }}
        lead={{ ro: "Vă arătăm programarea, formularele și fișa, așa cum le vede pacientul pe telefon.", en: "We show you booking, forms and the record, as the patient sees them on their phone." }}
      />
    </MotionRoot>
  );
}
