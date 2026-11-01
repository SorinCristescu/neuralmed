"use client";

import * as React from "react";
import { BarChart3, ClipboardCheck, PhoneCall, ShieldCheck, Stethoscope } from "lucide-react";

import { ArrowLink, Bi } from "@/components/features/landing/primitives";
import { MotionRoot } from "../motion";
import {
  CAPTION,
  CTABand,
  FeatureGrid,
  PageHero,
  ProductShot,
  Section,
} from "../primitives";

// Rapoarte: what /reports actually holds (src/components/features/reports,
// src/app/(practice)/reports). SIUI reporting and e-prescription are not built
// and appear only as "in progress". Evidence: docs/marketing/texte-landing.md §6.

export function ReportingPage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Rapoarte", en: "Reports" }}
        title={{ ro: "Cum merge cabinetul, dintr-o privire.", en: "How the practice is doing, at a glance." }}
        lead={{
          ro: "Rapoartele se construiesc din ce se întâmplă deja în NeuralMed, fără nimic de completat în plus. Filtrați după perioadă, medic și specialitate și exportați în Excel.",
          en: "Reports are built from what already happens in NeuralMed, with nothing extra to fill in. Filter by period, physician and specialty, and export to Excel.",
        }}
        ctas={
          <ArrowLink href="/contact#demo" className="h-13 px-6">
            <Bi ro="Solicitați acces la demo" en="Get demo access" />
          </ArrowLink>
        }
        aside={
          <ProductShot
            shot="rapoarte/activitate"
            priority
            alt="Rapoarte › Operațional: vizite, anulări, neprezentări și programările pe canale, pe o lună."
            caption={{ ro: "Raportul operațional al unei luni, pentru fiecare medic.", en: "The operational report for one month, per physician." }}
          />
        }
      />

      <Section
        id="reports"
        chip={{ number: "02", ro: "Ce vedeți", en: "What you see" }}
        title={{ ro: "Patru rapoarte, aceleași filtre.", en: "Four reports, the same filters." }}
        lead={{
          ro: "Fiecare medic își vede propria activitate. Administratorul vede tot cabinetul.",
          en: "Each physician sees their own activity. The admin sees the whole practice.",
        }}
      >
        <FeatureGrid
          columns={4}
          items={[
            { icon: <BarChart3 />, title: { ro: "Operațional", en: "Operational" }, body: { ro: "Vizite, anulări, neprezentări. Programările pe canale (Recepția AI, aplicația pacientului, venit direct, recepție), pentru fiecare medic și specialitate.", en: "Visits, cancellations, no-shows. Bookings by channel (AI reception, patient app, walk-in, front desk), per physician and specialty." } },
            { icon: <PhoneCall />, title: { ro: "Recepția AI", en: "AI reception" }, body: { ro: "Pe Premium: apeluri, programări, mutări, anulări și câte au ajuns la un om.", en: "On Premium: calls, bookings, moves, cancellations and how many reached a person." } },
            { icon: <Stethoscope />, title: { ro: "Clinic", en: "Clinical" }, body: { ro: "Consultații, note Scrib AI, documente extrase, întrebări puse asistentului.", en: "Visits, Scrib AI notes, extracted documents, questions put to the assistant." } },
            { icon: <ShieldCheck />, title: { ro: "Conformitate", en: "Compliance" }, body: { ro: "Jurnalul de acces (cine a deschis ce fișă și când) și consimțămintele, de exportat oricând.", en: "The access log (who opened which record, and when) and consents, exportable any time." } },
          ]}
        />
      </Section>

      <Section
        id="trends"
        chip={{ number: "03", ro: "Tendințe și exporturi", en: "Trends and exports" }}
        title={{ ro: "Ultimele șase luni. Și raportul lunii, pe e-mail.", en: "The last six months. And the monthly report, by e-mail." }}
        lead={{
          ro: "Pe 1 ale fiecărei luni, administratorul primește pe e-mail rezumatul lunii trecute. Orice raport se exportă în Excel sau CSV.",
          en: "On the 1st of every month, the admin gets last month's summary by e-mail. Any report exports to Excel or CSV.",
        }}
        className="bg-(--lp-panel)"
      >
        <div className="grid gap-10 md:grid-cols-2 md:gap-8">
          <ProductShot shot="rapoarte/tendinte" alt="Tendințele pe ultimele șase luni." caption={{ ro: "Tendințele pe ultimele șase luni.", en: "Trends over the last six months." }} />
          <ProductShot shot="rapoarte/export" alt="Rapoarte › Export: exporturile operaționale, clinice și de conformitate." caption={{ ro: "Exporturile: operațional, clinic, conformitate.", en: "Exports: operational, clinical, compliance." }} />
        </div>
      </Section>

      <Section
        id="cnas"
        chip={{ number: "04", ro: "CNAS", en: "CNAS" }}
        title={{ ro: "Verificările CNAS, din fișă.", en: "CNAS checks, from the record." }}
      >
        <div className="grid gap-6 md:grid-cols-[1fr_1fr] md:items-start">
          <FeatureGrid
            columns={2}
            items={[
              { icon: <ClipboardCheck />, title: { ro: "Asiguratul", en: "Insured status" }, body: { ro: "Verificați statutul de asigurat al pacientului direct din fișă.", en: "Check the patient's insured status right from the record." } },
              { icon: <ClipboardCheck />, title: { ro: "Biletele primite", en: "Incoming referrals" }, body: { ro: "Căutați biletul de trimitere cu care vine pacientul.", en: "Look up the referral the patient comes with." } },
            ]}
          />
          <div data-rv className="grid gap-3">
            <p className={CAPTION}>
              <Bi
                ro="Verificările trec prin agentul NeuralMed, instalat pe un calculator din cabinet."
                en="The checks go through the NeuralMed agent, installed on a practice computer."
              />
            </p>
            <p className={CAPTION}>
              <Bi
                ro="Raportarea SIUI și rețeta electronică sunt în lucru."
                en="SIUI reporting and e-prescriptions are in progress."
              />
            </p>
          </div>
        </div>
      </Section>

      <CTABand
        title={{ ro: "Vedeți rapoartele pe un cabinet demo.", en: "See the reports on a demo practice." }}
        lead={{ ro: "Primiți acces la un cabinet demo, cu pacienți și programări fictive, și explorați singur rapoartele.", en: "Get access to a demo practice with sample patients and appointments, and explore the reports yourself." }}
      />
    </MotionRoot>
  );
}
