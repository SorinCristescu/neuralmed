"use client";

import * as React from "react";
import { FileUp, Languages, Lock, Mic, NotebookPen, PenLine } from "lucide-react";

import { ArrowLink, Bi, DiagramFrame } from "@/components/features/landing/primitives";
import { NoteDocuments } from "../illustrations/note-documents";
import { ScribDraft } from "../illustrations/scrib-draft";
import { MotionRoot } from "../motion";
import {
  CAPTION,
  CTABand,
  FAQ,
  FeatureGrid,
  PageHero,
  ProductShot,
  Section,
  StatRow,
  StepFlow,
} from "../primitives";

// Scrib AI (Professional and Premium). The draft is produced AFTER the visit
// (src/inngest/process-visit-recording.ts), so nothing here says "live" or
// "real time". Claims and their evidence: docs/marketing/texte-landing.md §2.

export function ScribPage() {
  return (
    <MotionRoot>
      <PageHero
        chip={{ number: "01", ro: "Scrib AI · Professional", en: "Scrib AI · Professional" }}
        title={{
          ro: "Tu vorbești cu pacientul. Scrib AI scrie schița.",
          en: "You talk to the patient. Scrib AI writes the draft.",
        }}
        lead={{
          ro: "Pornești înregistrarea cu acordul pacientului. La câteva minute după vizită, schița notei e pe formularul tău (anamneză, examen, diagnostic, plan), cu citatul din transcriere lângă fiecare câmp. Confirmi, corectezi sau respingi fiecare câmp.",
          en: "Start recording with the patient's consent. A few minutes after the visit the draft note is on your form (history, exam, diagnosis, plan), with the transcript quote beside every field. Confirm, correct or reject each field.",
        }}
        ctas={
          <>
            <ArrowLink href="/contact#demo" className="h-13 px-6">
              <Bi ro="Vezi Scrib AI într-un demo" en="See Scrib AI in a demo" />
            </ArrowLink>
            <ArrowLink href="/pricing" variant="ghost" className="h-13 px-6">
              <Bi ro="Prețuri" en="Pricing" />
            </ArrowLink>
          </>
        }
        aside={
          <DiagramFrame enlarge={false}>
            <ScribDraft />
          </DiagramFrame>
        }
      />

      <Section dark className="py-16 md:py-20">
        <StatRow
          items={[
            { value: "0", label: { ro: "note în fișă fără confirmarea ta", en: "notes in the record without your confirmation" } },
            { value: "1 câmp", label: { ro: "pe rând: fiecare are sursa lui din transcriere", en: "at a time: each with its source in the transcript" } },
            { value: "RO", label: { ro: "transcriere în limba română", en: "transcription in Romanian" } },
            { value: "Anonim", label: { ro: "textul ajunge la AI fără datele de identitate ale pacientului", en: "the text reaches the AI without the patient's identity data" } },
          ]}
        />
      </Section>

      <Section
        id="how"
        chip={{ number: "02", ro: "Cum funcționează", en: "How it works" }}
        title={{ ro: "Pornești înregistrarea. Schița vine între pacienți.", en: "Start recording. The draft arrives between patients." }}
      >
        <StepFlow
          steps={[
            { title: { ro: "Acordul, o singură dată", en: "Consent, once" }, body: { ro: "Pacientul își dă acordul pentru înregistrare la cabinet, pe hârtie sau pe tableta din recepție. Fără acord, înregistrarea nu pornește.", en: "The patient consents to recording at the practice, on paper or on the reception tablet. Without consent, recording won't start." } },
            { title: { ro: "Înregistrezi consultația", en: "You record the visit" }, body: { ro: "Din browser, pe laptop sau tabletă. Dacă tab-ul se închide, înregistrarea se reia.", en: "In the browser, on a laptop or tablet. If the tab closes, the recording resumes." } },
            { title: { ro: "Transcriere și schiță", en: "Transcript and draft" }, body: { ro: "După vizită, audio-ul se transcrie în română, datele de identitate se scot, iar AI-ul completează formularul cabinetului. Fiecare câmp vine cu citatul din care a fost scris și un nivel de încredere.", en: "After the visit the audio is transcribed in Romanian, identity data is removed and the AI fills in the practice's form. Every field comes with the quote it was written from and a confidence level." } },
            { title: { ro: "Confirmi câmp cu câmp", en: "You confirm field by field" }, body: { ro: "Medicația se confirmă linie cu linie. La diagnostic, AI-ul propune termeni, iar tu alegi codul ICD-10 din nomenclator. După confirmare, nota nu se mai modifică, doar se completează.", en: "Medication is confirmed line by line. For the diagnosis the AI suggests terms and you pick the ICD-10 code from the nomenclature. Once confirmed, the note can't be changed, only amended." } },
          ]}
          aside={
            <ProductShot
              shot="consultatia/schita"
              alt="Revizuirea schiței: câmpul Motivul prezentării cu citatul din transcriere și butoanele Confirmă, Editează, Respinge; transcrierea anonimizată în dreapta."
              caption={{ ro: "Revizuirea: câmpul propus, citatul din transcriere și Confirmă / Editează / Respinge.", en: "Review: the proposed field, its transcript quote and Confirm / Edit / Reject." }}
            />
          }
        />
      </Section>

      <Section
        id="flows"
        chip={{ number: "03", ro: "Trei moduri de lucru", en: "Three ways to work" }}
        title={{ ro: "Cu înregistrare, fără înregistrare sau din buletin.", en: "With a recording, without one, or from a lab report." }}
        className="bg-(--lp-panel)"
      >
        <FeatureGrid
          items={[
            { icon: <Mic />, title: { ro: "Consultație înregistrată", en: "Recorded visit" }, body: { ro: "Schița notei vine după vizită, pe formularul tău, cu sursa fiecărui câmp.", en: "The draft note arrives after the visit, on your form, with each field's source." } },
            { icon: <PenLine />, title: { ro: "Consultație fără înregistrare", en: "Visit without recording" }, body: { ro: "Pacientul nu vrea să fie înregistrat? Scrii nota pe același formular, chiar și fără internet. Ciorna se sincronizează când revii online.", en: "Patient doesn't want to be recorded? Write the note on the same form, even offline. The draft syncs when you're back online." } },
            { icon: <FileUp />, title: { ro: "Buletine de analize", en: "Lab reports" }, body: { ro: "Încarci buletinul PDF. NeuralMed extrage valorile ca ciornă, iar tu le confirmi una câte una înainte să intre în fișă.", en: "Upload the lab PDF. NeuralMed extracts the values as a draft, and you confirm them one by one before they enter the record." } },
          ]}
        />
      </Section>

      <Section
        id="output"
        chip={{ number: "04", ro: "Ce produce", en: "What it produces" }}
        title={{ ro: "Nota confirmată, plus documentele care pleacă din ea.", en: "The confirmed note, and the documents that follow from it." }}
      >
        <div className="grid gap-12 lg:grid-cols-[1fr_1fr] lg:items-center">
          <div>
            <ul className="grid gap-3 font-mono text-sm sm:grid-cols-2">
              {[
                ["Anamneză, examen, plan: câmpurile formularului tău", "History, exam, plan: your form's fields"],
                ["Diagnostic, cu codul ICD-10 ales de tine", "Diagnosis, with the ICD-10 code you pick"],
                ["Rețeta: medicația confirmată, pe PDF cu antetul cabinetului", "The prescription: confirmed medication, as a PDF on your letterhead"],
                ["Scrisoarea medicală și cea de trimitere, schițate din notă", "Medical and referral letters, drafted from the note"],
                ["Sumarul pentru pacient, în aplicația lui", "The patient summary, in their app"],
              ].map(([ro, en], i) => (
                <li key={i} data-rv className="flex items-start gap-3 border border-(--lp-hairline) bg-(--lp-surface) px-4 py-3 text-(--lp-ink)">
                  <span aria-hidden className="mt-1.5 h-2.5 w-2.5 shrink-0 bg-(--lp-primary)" />
                  <Bi ro={ro} en={en} />
                </li>
              ))}
            </ul>
            <p data-rv className={`${CAPTION} mt-5`}>
              <Bi ro="Rețeta electronică CNAS și biletele de trimitere CNAS sunt în lucru." en="CNAS e-prescriptions and CNAS referral forms are in progress." />
            </p>
          </div>
          <DiagramFrame enlarge={false}>
            <NoteDocuments />
          </DiagramFrame>
        </div>
      </Section>

      <Section
        id="review"
        chip={{ number: "05", ro: "Revizuire", en: "Review" }}
        title={{ ro: "Fiecare propunere e marcată ca propunere.", en: "Every suggestion is marked as a suggestion." }}
        lead={{ ro: "Ce confirmi intră în fișă; ce respingi, dispare. Medicația nu se confirmă în bloc: linie cu linie.", en: "What you confirm enters the record; what you reject disappears. Medication is never confirmed in bulk: line by line." }}
        className="bg-(--lp-panel)"
      >
        <div className="grid gap-10 md:grid-cols-2 md:gap-8">
          <ProductShot shot="consultatia/medicamente" alt="Câmpul Tratament din revizuire, cu liniile de medicamente și butonul Confirmă linia." caption={{ ro: "Medicația: fiecare linie se confirmă separat.", en: "Medication: every line is confirmed separately." }} />
          <ProductShot shot="consultatia/manuala" alt="Formularul notei manuale, pentru o consultație fără înregistrare." caption={{ ro: "Consultație fără înregistrare: același formular, completat de tine.", en: "Visit without recording: the same form, filled in by you." }} />
        </div>
      </Section>

      <Section
        id="safety"
        chip={{ number: "06", ro: "Siguranță", en: "Safety" }}
        title={{ ro: "Pacientul își dă acordul. Tu ești autorul.", en: "The patient consents. You are the author." }}
      >
        <FeatureGrid
          columns={3}
          items={[
            { icon: <Lock />, title: { ro: "Nimic fără acord", en: "Nothing without consent" }, body: { ro: "Fără consimțământul de înregistrare al pacientului, butonul nu pornește.", en: "Without the patient's recording consent, the button won't start." } },
            { icon: <Languages />, title: { ro: "Anonimizat", en: "De-identified" }, body: { ro: "Transcrierea ajunge la modelul care scrie schița fără datele de identitate ale pacientului. Furnizorul de transcriere nu păstrează nimic.", en: "The transcript reaches the model that writes the draft without the patient's identity data. The transcription provider keeps nothing." } },
            { icon: <NotebookPen />, title: { ro: "Tu ești autorul", en: "You are the author" }, body: { ro: "Scrib AI nu decide nimic medical. Propune, cu sursa. Tu confirmi.", en: "Scrib AI decides nothing medical. It proposes, with the source. You confirm." } },
          ]}
        />
      </Section>

      <Section chip={{ number: "07", ro: "Întrebări", en: "Questions" }} title={{ ro: "Întrebări frecvente", en: "Frequently asked" }}>
        <FAQ
          items={[
            { q: { ro: "Ce se întâmplă dacă pacientul nu vrea să fie înregistrat?", en: "What if the patient doesn't want to be recorded?" }, a: { ro: "Alegi „Consultație fără înregistrare” și scrii nota pe același formular. Fișa arată la fel.", en: "Choose “Visit without recording” and write the note on the same form. The record looks the same." } },
            { q: { ro: "Pe ce specialități merge?", en: "Which specialties does it work for?" }, a: { ro: "Pe orice formular de notă. Transcrierea e în română. Vocabularul medical de specialitate e activ acum pentru cardiologie; celelalte specialități vin pe rând.", en: "Any note form. Transcription is in Romanian. Specialty medical vocabulary is active for cardiology today; other specialties follow." } },
            { q: { ro: "Cât durează schița?", en: "How long does the draft take?" }, a: { ro: "Câteva minute după ce oprești înregistrarea. O găsești în coada de revizuit, de unde o confirmi între pacienți.", en: "A few minutes after you stop recording. It waits in your review queue, to confirm between patients." } },
            { q: { ro: "Merge pe telefon?", en: "Does it work on a phone?" }, a: { ro: "Revizuirea și nota fără înregistrare merg pe telefon. Pentru înregistrare recomandăm laptopul sau tableta din cabinet.", en: "Review and the no-recording note work on a phone. For recording we recommend the practice laptop or tablet." } },
          ]}
        />
      </Section>

      <CTABand
        title={{ ro: "Adu un formular. Îl vezi completat într-un demo.", en: "Bring a form. Watch it filled in during a demo." }}
        lead={{ ro: "Ne trimiți dinainte formularul de notă al cabinetului și îți arătăm Scrib AI pe el, într-o oră.", en: "Send us your practice's note form beforehand and we show you Scrib AI on it, in one hour." }}
      />
    </MotionRoot>
  );
}
