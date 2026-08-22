"use client";

import * as React from "react";
import { FileSpreadsheet, Receipt, Send } from "lucide-react";

import { PaperDiagram } from "@/components/features/landing/diagrams";
import { ArrowLink, Bi, DiagramFrame } from "@/components/features/landing/primitives";
import { MotionRoot } from "../motion";
import {
  CTABand,
  FeatureGrid,
  PageHero,
  ScreenshotPlaceholder,
  Section,
} from "../primitives";

// Template page: structure is final, copy is a first draft to be replaced
// once the reporting scope is decided. Keep sections; swap text.
export function ReportingPage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Raportare", en: "Reporting" }}
        title={{ ro: "Birocrația CNAS, pregătită automat.", en: "CNAS paperwork, prepared automatically." }}
        lead={{
          ro: "Serviciile consultațiilor semnate devin raportare SIUI, facturi și bilete de trimitere — pregătite de NeuralMed, verificate și trimise cu confirmarea ta.",
          en: "The services of signed visits become SIUI reporting, invoices and referrals — prepared by NeuralMed, reviewed and sent with your confirmation.",
        }}
        ctas={
          <ArrowLink href="/contact#demo" className="h-13 px-6">
            <Bi ro="Programează demo" en="Book a demo" />
          </ArrowLink>
        }
        aside={
          <DiagramFrame>
            <PaperDiagram />
          </DiagramFrame>
        }
      />

      <Section
        chip={{ number: "02", ro: "Ce acoperă", en: "What it covers" }}
        title={{ ro: "Tot ce e în jurul actului medical.", en: "Everything around the medical act." }}
      >
        {/* TODO copy: confirm the three reporting pillars once scope is set. */}
        <FeatureGrid
          items={[
            { icon: <FileSpreadsheet />, title: { ro: "Raportare CNAS / SIUI", en: "CNAS / SIUI reporting" }, body: { ro: "TODO — descriere scurtă a fluxului de raportare.", en: "TODO — short description of the reporting flow." } },
            { icon: <Receipt />, title: { ro: "Facturare", en: "Invoicing" }, body: { ro: "TODO — descriere scurtă a facturării.", en: "TODO — short description of invoicing." } },
            { icon: <Send />, title: { ro: "Bilete și scrisori", en: "Referrals and letters" }, body: { ro: "TODO — descriere scurtă a documentelor emise.", en: "TODO — short description of issued documents." } },
          ]}
        />
      </Section>

      <Section
        chip={{ number: "03", ro: "Ecranul", en: "The screen" }}
        title={{ ro: "Raportul lunii, dintr-o privire.", en: "The month's report, at a glance." }}
        className="bg-(--lp-panel)"
      >
        <ScreenshotPlaceholder
          id="billing/report"
          caption={{ ro: "TODO — descrierea ecranului de raportare.", en: "TODO — description of the reporting screen." }}
        />
      </Section>

      <CTABand
        title={{ ro: "Vrei să vezi raportarea pe datele tale?", en: "Want to see reporting on your own data?" }}
        lead={{ ro: "Programează o demonstrație și îți arătăm fluxul complet.", en: "Book a demo and we walk you through the full flow." }}
      />
    </MotionRoot>
  );
}
