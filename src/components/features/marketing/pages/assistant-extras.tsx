"use client";

import * as React from "react";
import {
  CalendarClock,
  FileSearch,
  FlaskConical,
  Pill,
  Search,
  Sparkles,
} from "lucide-react";

import { SectionChip } from "@/components/features/landing/primitives";
import { FeatureGrid, H2, ScreenshotPlaceholder } from "../primitives";
import { Bi } from "@/components/features/landing/primitives";

// Extra screens for /asistent-virtual, slotted into the landing story after
// "I act": what you can ask, and what the assistant looks like in the app.
// Plain data-reveal sections — the landing's motion hook picks them up.
export function AssistantCapabilitiesSection() {
  return (
    <section id="s-capabilities" data-reveal className="mx-auto max-w-300 px-8 py-28">
      <div data-rv className="mb-7">
        <SectionChip number="09" labelRo="Ce poți cere" labelEn="What you can ask" />
      </div>
      <h2 data-split className={`${H2} mb-12 max-w-200`}>
        <Bi ro="Orice ai cere unui asistent bun. Și primești pe loc." en="Anything you'd ask a good assistant. Answered on the spot." />
      </h2>
      <FeatureGrid
        columns={3}
        items={[
          { icon: <Search />, title: { ro: "„Caută pacientul Popescu, născut în '71”", en: "“Find patient Popescu, born in '71”" }, body: { ro: "Găsește fișa, îți spune ultima vizită și ce e restant — fără să deschizi nimic.", en: "Finds the record, tells you the last visit and what's outstanding — without opening anything." } },
          { icon: <FileSearch />, title: { ro: "„Rezumă-mi istoricul lui”", en: "“Summarise his history”" }, body: { ro: "Diagnostice, tratamente, alergii, ultimele analize — în cinci rânduri, înainte să intre în cabinet.", en: "Diagnoses, treatments, allergies, latest labs — in five lines, before they walk in." } },
          { icon: <Pill />, title: { ro: "„Pregătește rețeta cu aceleași medicamente”", en: "“Prepare the prescription with the same drugs”" }, body: { ro: "Schița rețetei, cu medicamentele de pe rețeta anterioară. Medicul verifică și semnează.", en: "The prescription draft, with the drugs from the previous prescription. The physician checks and signs." } },
          { icon: <FlaskConical />, title: { ro: "„Ce arată analizele de ieri?”", en: "“What do yesterday's labs show?”" }, body: { ro: "Rezultatele de ieri, alături de cele anterioare.", en: "Yesterday's results, next to the previous ones." } },
          { icon: <CalendarClock />, title: { ro: "„Programează-i control peste 3 luni”", en: "“Book a check-up in 3 months”" }, body: { ro: "Găsește fereastra și face programarea — după OK-ul tău. Pacientul primește confirmarea pe email.", en: "Finds the window and books it — after your OK. The patient gets the confirmation by e-mail." } },
          { icon: <Sparkles />, title: { ro: "„Completează declarația GDPR”", en: "“Fill in the GDPR declaration”" }, body: { ro: "Formularele cabinetului, pre-completate din fișă, trimise la semnat.", en: "The practice's forms, pre-filled from the record, sent for signature." } },
        ]}
      />
      <div className="mt-16 grid items-end gap-8 md:grid-cols-3">
        <ScreenshotPlaceholder id="assistant/panel" caption={{ ro: "Panoul asistentului, deschis lângă fișa pacientului: întrebi, primești, acționezi.", en: "The assistant panel, open next to the patient record: ask, receive, act." }} />
        <ScreenshotPlaceholder id="assistant/voice" variant="tablet" caption={{ ro: "Modul voce: vorbești, îți răspunde, cu confirmarea acțiunilor pe ecran.", en: "Voice mode: you speak, it replies, with actions confirmed on screen." }} />
        <ScreenshotPlaceholder id="kiosk/assistant" variant="phone" caption={{ ro: "Pe telefon, între cabinete: aceleași răspunsuri, aceeași fișă.", en: "On the phone, between rooms: the same answers, the same record." }} />
      </div>
    </section>
  );
}
