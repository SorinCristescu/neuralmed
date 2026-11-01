"use client";

import * as React from "react";
import {
  CalendarClock,
  ClipboardList,
  FileSearch,
  ListChecks,
  MessageSquareText,
  Navigation,
} from "lucide-react";

import { Bi, SectionChip } from "@/components/features/landing/primitives";
import { FeatureGrid, H2, ProductShot } from "../primitives";

// Extra screens for /asistent-virtual, slotted into the landing story after
// "I act": what you can ask (each card maps to a real tool in
// src/features/assistant/server/agent.ts), and the assistant in the app.
// Plain data-reveal sections — the landing's motion hook picks them up.
export function AssistantCapabilitiesSection() {
  return (
    <section id="s-capabilities" data-reveal className="mx-auto max-w-300 px-8 py-28">
      <div data-rv className="mb-7">
        <SectionChip number="05" labelRo="Ce poți cere" labelEn="What you can ask" />
      </div>
      <h2 data-split className={`${H2} mb-12 max-w-200`}>
        <Bi ro="Ce îmi puteți cere." en="What you can ask me." />
      </h2>
      <FeatureGrid
        columns={3}
        items={[
          { icon: <FileSearch />, title: { ro: "„Rezumă-mi istoricul lui”", en: "“Summarise his history”" }, body: { ro: "Diagnostice, medicație, alergii, ultimele analize și vizite, înainte să intre în cabinet.", en: "Diagnoses, medication, allergies, the latest labs and visits, before they walk in." } },
          { icon: <ClipboardList />, title: { ro: "„Ce a completat la chestionar?”", en: "“What did they put on the questionnaire?”" }, body: { ro: "Răspunsurile pacientului la formularele dinaintea vizitei.", en: "The patient's answers to the pre-visit forms." } },
          { icon: <CalendarClock />, title: { ro: "„Programează-i control peste trei luni”", en: "“Book a check-up in 3 months”" }, body: { ro: "Vă propun ora. După ce confirmați, pacientul primește confirmarea pe e-mail.", en: "I propose the time. Once you confirm, the patient gets the e-mail confirmation." } },
          { icon: <MessageSquareText />, title: { ro: "„Scrie-i că rezultatele sunt bune”", en: "“Tell her the results are fine”" }, body: { ro: "Vă propun o Notă de la medic. După confirmare, apare în aplicația pacientului, iar el primește un e-mail că are o notă nouă.", en: "I propose a Physician's note. Once confirmed it appears in the patient app, and they get an e-mail that a new note is waiting." } },
          { icon: <ListChecks />, title: { ro: "„Ce am de revizuit?”", en: "“What do I have to review?”" }, body: { ro: "Schițele Scrib AI care așteaptă confirmarea dumneavoastră.", en: "The Scrib AI drafts waiting for your confirmation." } },
          { icon: <Navigation />, title: { ro: "„Unde setez programul?”", en: "“Where do I set my hours?”" }, body: { ro: "Deschid ecranul potrivit sau pornesc ghidul pas cu pas.", en: "I open the right screen or start the step-by-step guide." } },
        ]}
      />
      <div className="mt-16 grid gap-10 md:grid-cols-2 md:gap-8">
        <ProductShot shot="asistent-ai/panou" alt="Panoul asistentului, deschis peste ecranul Azi." caption={{ ro: "Panoul asistentului, lângă ce lucrați: întrebați, primiți răspunsul, confirmați.", en: "The assistant panel, beside your work: ask, get the answer, confirm." }} />
        <ProductShot shot="asistent-ai/card-confirmare" alt="Cardul Programare propusă, cu butoanele de confirmare." caption={{ ro: "O propunere de programare: nimic nu se schimbă până nu confirmați.", en: "A proposed booking: nothing changes until you confirm." }} />
      </div>
    </section>
  );
}
