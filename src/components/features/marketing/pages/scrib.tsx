"use client";

import * as React from "react";
import { FileUp, Languages, Mic, PenLine, Timer } from "lucide-react";

import { ScribeDiagram } from "@/components/features/landing/diagrams";
import { ArrowLink, Bi, DiagramFrame } from "@/components/features/landing/primitives";
import { WaveToDocDiagram } from "../diagrams";
import { MotionRoot } from "../motion";
import {
  CTABand,
  FAQ,
  FeatureGrid,
  PageHero,
  ScreenshotPlaceholder,
  Section,
  StatRow,
  StepFlow,
} from "../primitives";

export function ScribPage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Scrib AI", en: "Scrib AI" }}
        title={{
          ro: "Tu vorbești cu pacientul. NeuralMed scrie.",
          en: "You talk to the patient. NeuralMed writes.",
        }}
        lead={{
          ro: "Scrib AI ascultă consultația — cu consimțământ afișat — și schițează nota direct pe formularul tău: anamneză, examen, diagnostic, plan. Ți-o dă la confirmat câmp cu câmp. Tu semnezi, întotdeauna.",
          en: "Scrib AI listens to the visit — consent displayed — and drafts the note straight onto your form: history, exam, diagnosis, plan. It hands it to you to confirm, field by field. You sign, always.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Vezi o consultație scrisă live" en="See a visit written live" />
            </ArrowLink>
            <ArrowLink href="/pricing" variant="ghost" className="h-13 px-6">
              <Bi ro="Prețuri" en="Pricing" />
            </ArrowLink>
          </>
        }
        aside={
          <DiagramFrame>
            <WaveToDocDiagram />
          </DiagramFrame>
        }
      />

      <Section dark className="py-16 md:py-20">
        <StatRow
          items={[
            { value: "5–10 min", label: { ro: "Economisite la fiecare pacient, doar din documentație.", en: "Saved per patient, on documentation alone." } },
            { value: "160 ms", label: { ro: "Latența vocii — nota se scrie în timp ce vorbești.", en: "Voice latency — the note writes itself as you speak." } },
            { value: "RO", label: { ro: "Termeni medicali românești, diacritice corecte, abrevieri înțelese.", en: "Romanian medical terms, correct diacritics, abbreviations understood." } },
            { value: "0", label: { ro: "Note care intră în fișă fără semnătura ta.", en: "Notes entering the record without your signature." } },
          ]}
        />
      </Section>

      <Section
        id="live"
        chip={{ number: "02", ro: "Consultația live", en: "The live visit" }}
        title={{ ro: "Pornești sesiunea. Restul se întâmplă singur.", en: "Start the session. The rest happens by itself." }}
      >
        <StepFlow
          steps={[
            { title: { ro: "Consimțământul, pe tabletă", en: "Consent, on the tablet" }, body: { ro: "Pacientul vede că se înregistrează și confirmă. Fără consimțământ, nu se pornește nimic.", en: "The patient sees recording is on and confirms. Without consent, nothing starts." } },
            { title: { ro: "Ascultă și transcrie", en: "Listens and transcribes" }, body: { ro: "Recunoaștere vocală antrenată pe limbaj medical românesc. Distinge medicul de pacient.", en: "Speech recognition trained on Romanian medical language. Tells doctor from patient." } },
            { title: { ro: "Structurează pe formularul tău", en: "Structures onto your form" }, body: { ro: "Nu un rezumat generic: câmpurile tale, în ordinea ta, cu codurile ICD-10 propuse.", en: "Not a generic summary: your fields, in your order, with ICD-10 codes suggested." } },
            { title: { ro: "Tu confirmi, câmp cu câmp", en: "You confirm, field by field" }, body: { ro: "Corectezi ce vrei, semnezi, și nota intră în fișă. Între pacienți, nu acasă.", en: "Edit what you want, sign, and the note enters the record. Between patients, not at home." } },
          ]}
          aside={
            <ScreenshotPlaceholder
              id="scribe/live-session"
              variant="tablet"
              caption={{ ro: "Sesiunea live: transcrierea în stânga, nota care se completează în dreapta.", en: "The live session: transcript on the left, the note filling in on the right." }}
            />
          }
        />
      </Section>

      <Section
        id="flows"
        chip={{ number: "03", ro: "Trei moduri de lucru", en: "Three ways to work" }}
        title={{ ro: "Live, dictat sau din document. Cum îți e mai ușor.", en: "Live, dictated or from a document. Whichever suits you." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          items={[
            { icon: <Mic />, title: { ro: "Consultație live", en: "Live visit" }, body: { ro: "Microfonul tabletei din cabinet. Nota se scrie în timp ce discuți cu pacientul.", en: "The exam-room tablet's microphone. The note writes itself while you talk to the patient." } },
            { icon: <PenLine />, title: { ro: "Dictare după consultație", en: "Dictation after the visit" }, body: { ro: "30 de secunde de dictare la final și nota e structurată. Ideal pentru vizite la domiciliu.", en: "30 seconds of dictation at the end and the note is structured. Ideal for home visits." } },
            { icon: <FileUp />, title: { ro: "Import de documente", en: "Document import" }, body: { ro: "Analize PDF, scrisori, bilete: NeuralMed extrage valorile și le pune în fișă, ca draft de confirmat.", en: "Lab PDFs, letters, referrals: NeuralMed extracts the values and places them in the record, as a draft to confirm." } },
          ]}
        />
      </Section>

      <Section
        id="output"
        chip={{ number: "04", ro: "Ce produce", en: "What it produces" }}
        title={{ ro: "Tot ce semnezi într-o zi — schițat înainte să ceri.", en: "Everything you sign in a day — drafted before you ask." }}
      >
        <div className="grid gap-12 lg:grid-cols-[1fr_1fr] lg:items-center">
          <ul className="grid grid-cols-2 gap-3 font-mono text-[13px]">
            {[
              ["Anamneză", "History"], ["Examen obiectiv", "Physical exam"], ["Diagnostic ICD-10", "ICD-10 diagnosis"], ["Plan terapeutic", "Treatment plan"],
              ["Rețetă", "Prescription"], ["Scrisoare medicală", "Medical letter"], ["Bilet de trimitere", "Referral"], ["Sumar pentru pacient", "Patient summary"],
            ].map(([ro, en], i) => (
              <li key={i} data-rv className="flex items-center gap-3 border border-(--lp-hairline) bg-(--lp-surface) px-4 py-3 text-(--lp-ink)">
                <span className="h-2.5 w-2.5 shrink-0 bg-(--lp-primary)" />
                <Bi ro={ro} en={en} />
              </li>
            ))}
          </ul>
          <DiagramFrame>
            <ScribeDiagram />
          </DiagramFrame>
        </div>
      </Section>

      <Section
        id="review"
        chip={{ number: "05", ro: "Revizuire", en: "Review" }}
        title={{ ro: "Schița în stânga. Fișa semnată în dreapta.", en: "The draft on the left. The signed record on the right." }}
        lead={{ ro: "Fiecare propunere e marcată ca propunere. Ce confirmi devine document; ce nu, dispare.", en: "Every suggestion is marked as a suggestion. What you confirm becomes a document; what you don't, disappears." }}
        className="bg-(--lp-panel)"
      >
        <div className="grid gap-8 md:grid-cols-2">
          <ScreenshotPlaceholder id="scribe/review" caption={{ ro: "Revizuirea: câmpuri propuse, surse din transcriere, un click pentru a accepta.", en: "Review: proposed fields, sources in the transcript, one click to accept." }} />
          <ScreenshotPlaceholder id="patients/visit-summary" caption={{ ro: "Sumarul semnat, în fișa pacientului, gata de trimis pe WhatsApp.", en: "The signed summary, in the patient record, ready to send on WhatsApp." }} />
        </div>
      </Section>

      <Section
        id="safety"
        chip={{ number: "06", ro: "Siguranță", en: "Safety" }}
        title={{ ro: "Audio-ul e al pacientului. Nota e a ta.", en: "The audio belongs to the patient. The note belongs to you." }}
      >
        <FeatureGrid
          columns={3}
          items={[
            { icon: <Timer />, title: { ro: "Nimic stocat fără acord", en: "Nothing stored without consent" }, body: { ro: "Audio-ul se procesează și se șterge. Se păstrează doar dacă pacientul a consimțit explicit, în cabinet.", en: "Audio is processed and deleted. It is kept only if the patient explicitly consented, in the office." } },
            { icon: <Languages />, title: { ro: "Română, de la prima zi", en: "Romanian, from day one" }, body: { ro: "Model antrenat pe nomenclatorul medical românesc — de la „HTA” la „sdr. de colon iritabil”.", en: "Model trained on the Romanian medical vocabulary — from “HTA” to “sdr. de colon iritabil”." } },
            { icon: <PenLine />, title: { ro: "Semnătura ta, mereu", en: "Your signature, always" }, body: { ro: "Scrib AI nu decide nimic medical. Propune. Tu ești autorul fiecărui document.", en: "Scrib AI decides nothing medical. It proposes. You are the author of every document." } },
          ]}
        />
      </Section>

      <Section chip={{ number: "07", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări frecvente", en: "Frequently asked" }}>
        <FAQ
          items={[
            { q: { ro: "Ce se întâmplă dacă pacientul nu vrea să fie înregistrat?", en: "What if the patient doesn't want to be recorded?" }, a: { ro: "Nu pornești sesiunea live. Dictezi la final sau scrii ca până acum — fișa e aceeași.", en: "You don't start the live session. You dictate at the end or write as before — the record is the same." } },
            { q: { ro: "Cât de bună e transcrierea pe termeni de specialitate?", en: "How good is the transcript on specialist terms?" }, a: { ro: "Foarte bună pe specialitățile activate în cabinetul tău — modelul primește vocabularul specialității. Și oricum, nimic nu intră în fișă fără revizuirea ta.", en: "Very good on the specialties enabled for your practice — the model receives the specialty vocabulary. And nothing enters the record without your review anyway." } },
            { q: { ro: "Merge și pe telefon?", en: "Does it work on a phone?" }, a: { ro: "Da, pentru dictare și revizuire. Pentru consultația live recomandăm tableta din cabinet, cu consimțământul afișat pacientului.", en: "Yes, for dictation and review. For the live visit we recommend the exam-room tablet, with consent shown to the patient." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Adu un caz. Îl scriem împreună în 30 de minute.", en: "Bring a case. We write it together in 30 minutes." }}
        lead={{ ro: "Demo pe formularele tale, cu vocabularul specialității tale.", en: "A demo on your forms, with your specialty's vocabulary." }}
      />
    </MotionRoot>
  );
}
