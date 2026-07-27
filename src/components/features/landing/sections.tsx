import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { Moon, Sun } from "lucide-react";

import { useTheme, type Theme } from "@/components/theme-provider";
import {
  ActDiagram,
  AlwaysDiagram,
  AskDiagram,
  CostDiagram,
  JourneyDiagram,
  PaperDiagram,
  ScribeDiagram,
} from "./diagrams";
import { setLandingLang, useLandingLang } from "./lang-store";
import { ArrowLink, Bi, DiagramFrame, SectionChip, Stat } from "./primitives";
import { NARRATOR, type NarratedSectionId } from "./voice-lines";

// The landing's 12 screens + chrome, copy verbatim from the design artifact
// (Meddo Landing.dc.html — RO primary, EN secondary). The page speaks as
// Meddo applying for a job: hero, what-I'm-not FIRST (brand: honesty before
// capability), six capability screens, cost, references, salary (pricing),
// and the closing "name me" hire moment. Animation hooks (data-reveal /
// data-split / data-rv) are consumed by motion.ts.

const H2 =
  "font-sans text-[clamp(34px,4.4vw,54px)] font-bold leading-[1.06] tracking-[-0.02em] text-(--lp-ink)";
const BODY = "font-mono text-[15px] leading-[1.7]";

function CapabilitySection({
  id,
  chip,
  children,
  className,
}: {
  id: NarratedSectionId;
  chip: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  // Caption + spoken script come from the shared line map (voice-lines.ts), so
  // the on-screen narrator text and Ava's mp3 for this section can't drift.
  const narr = NARRATOR[id];
  return (
    <section
      id={id}
      data-reveal
      data-narr-ro={narr.ro}
      data-narr-en={narr.en}
      className={
        className ?? "mx-auto max-w-300 h-screen items-center px-8 pt-37.5"
      }
    >
      <div data-rv>{chip}</div>
      <div className="mt-7.5 grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] items-center gap-14">
        {children}
      </div>
    </section>
  );
}

// ── 01 · Hero ────────────────────────────────────────────────────────────────

export function HeroSection({ onToggleSound }: { onToggleSound: () => void }) {
  return (
    <section
      id="s-intro"
      data-reveal
      className="relative flex min-h-screen flex-col items-center justify-start px-8 pt-28 pb-12 text-center"
    >
      <div data-rv className="relative z-2 mb-6.5">
        <SectionChip
          number="01"
          labelRo="Ai nevoie de un asitent?"
          labelEn="Application"
        />
      </div>
      <div className="relative mb-2 flex items-center justify-center">
        <div
          aria-hidden
          className="absolute h-105 w-105 max-w-[88vw]"
          style={{
            backgroundImage:
              "radial-gradient(var(--lp-hairline) 1.2px, transparent 1.2px)",
            backgroundSize: "9px 9px",
          }}
        />
        {/* Layout anchor the fixed character rig maps onto (motion.ts). */}
        <div id="hero-char-slot" className="relative h-60 w-60" />
      </div>
      <h1
        data-split
        className="mt-7.5 mb-5.5 max-w-245 font-sans text-[clamp(46px,7vw,88px)] font-bold leading-[1.02] tracking-[-0.03em] text-(--lp-ink)"
      >
        <Bi
          ro={
            <>
              Bună — eu sunt{" "}
              <span className="name-cycle inline-block min-w-[3ch] text-left text-(--lp-primary)">
                Ava
              </span>
              .
            </>
          }
          en={
            <>
              Hi — I&rsquo;m{" "}
              <span className="name-cycle inline-block min-w-[3ch] text-left text-(--lp-primary)">
                Ava
              </span>
              .
            </>
          }
        />
      </h1>
      <p data-rv className={`${BODY} mb-7.5 max-w-150 text-(--lp-soft)`}>
        <Bi
          ro="Sau cum alegi tu să-mi spui, ca să ne fie familiar. Candidez la postul de asistent al cabinetului tău. Vrei să vezi ce știu să fac? Derulează — mă prezint pe scurt."
          en="Or whatever you’d like to call me, so we feel familiar. I’m applying to be your practice’s assistant. Want to see what I can do? Scroll — let me introduce myself."
        />
      </p>
      <div data-rv className="flex flex-col items-center gap-6.5">
        <div className="flex flex-wrap items-center justify-center gap-3">
          <ArrowLink href="/demo" variant="primary" className="px-4.5 py-3">
            <Bi ro="Programează demo" en="Book a demo" />
          </ArrowLink>
          <button
            id="sound-btn"
            type="button"
            onClick={onToggleSound}
            className="inline-flex cursor-pointer items-center gap-3 border border-(--lp-line) bg-(--lp-surface) px-4.5 py-3 font-mono text-xs tracking-[0.04em] uppercase text-(--lp-ink) transition-colors duration-150 ease-out hover:bg-(--lp-panel) focus-visible:outline-1 focus-visible:outline-[#005fcc]"
          >
          <span aria-hidden className="inline-flex h-3.5 items-center gap-0.75">
            <span data-wavebar />
            <span data-wavebar />
            <span data-wavebar />
          </span>
          <span data-snd="off">
            <Bi ro="Pornește sunetul" en="Turn sound on" />
          </span>
          <span data-snd="on">
            <Bi ro="Sunet pornit — îți vorbesc" en="Sound on — I’m speaking" />
          </span>
        </button>
        </div>
        <span className="font-mono text-[10px] tracking-widder uppercase text-(--lp-faint)">
          <Bi
            ro="Asistent automat, nu o persoană — ți-o spun mereu · Pornește sunetul ca să-mi auzi vocea"
            en="Automated assistant, not a person — I’ll always say so · Turn sound on to hear my voice"
          />
        </span>
      </div>
    </section>
  );
}

// The scroll cue lives at the landing root (not inside the hero) so it stays
// pinned to the viewport bottom the whole way down the page. Decorative +
// click-through, so it never blocks the content it floats over.
export function ScrollCue() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-1.5 pt-5 pb-6.5 font-mono text-[10px] tracking-[0.06em] uppercase text-(--lp-muted)"
    >
      <span>
        <Bi ro="Derulează — mă prezint" en="Scroll — I’ll introduce myself" />
      </span>
      <span id="cue-arrow" className="text-sm">
        ↓
      </span>
    </div>
  );
}

// ── 02 · What I'm not ────────────────────────────────────────────────────────

export function NotSection() {
  return (
    <section
      id="s-not"
      data-reveal
      data-narr-ro={NARRATOR["s-not"].ro}
      data-narr-en={NARRATOR["s-not"].en}
      className="mx-auto max-w-300 px-8 pt-37.5"
    >
      <div data-rv>
        <SectionChip number="02" labelRo="Ce nu sunt" labelEn="What I'm not" />
      </div>
      <div className="mt-7.5 grid grid-cols-[repeat(auto-fit,minmax(340px,1fr))] items-start gap-14">
        <h2 data-split className={H2}>
          <Bi
            ro="Înainte să-ți spun ce nu fac."
            en="Before I tell you what I don’t."
          />
        </h2>
        <div className="border-l border-dashed border-(--lp-hairline) pl-12">
          <p data-rv className={`${BODY} mb-4 text-(--lp-ink)`}>
            <Bi
              ro="Nu pun diagnostice. Nu recomand tratamente. Nu iau nicio decizie clinică. Schițez nota din ce s-a spus în consultație — tu confirmi, tu decizi, tu semnezi. Ca până acum."
              en="I don’t diagnose. I don’t recommend treatment. I make no clinical decision. I draft the note from what was said — you confirm, you decide, you sign. Same as now."
            />
          </p>
          <p data-rv className={`${BODY} text-(--lp-muted)`}>
            <Bi
              ro="Nimic nu intră în fișa pacientului fără apobarea ta explicita. Și oricât de fermecător aș fi: sunt un asistent automat, și ți-o spun de fiecare dată."
              en="Nothing enters the patient record without your explicit click. And however charming I get: I’m an automated assistant, and I say so every time."
            />
          </p>
        </div>
      </div>
    </section>
  );
}

// ── 03–09 · Capabilities ─────────────────────────────────────────────────────

export function JourneySection() {
  return (
    <CapabilitySection
      id="s-journey"
      chip={
        <SectionChip
          number="03"
          labelRo="Parcursul pacientului"
          labelEn="Patient journey"
        />
      }
    >
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi
            ro="Mă ocup de fiecare interacțiune cu pacientul."
            en="I handle every patient interaction. End to end."
          />
        </h2>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="Programare, reamintiri, chestionar înainte de vizită, sumar pe înțelesul pacientului după, follow-up, rechemarea pacienților cronici. Niciun pacient nu se pierde pe drum."
            en="Booking, reminders, pre-visit intake, a plain-language summary after, follow-up, chronic-patient recall. No patient falls through."
          />
        </p>
      </div>
      <DiagramFrame>
        <JourneyDiagram />
      </DiagramFrame>
    </CapabilitySection>
  );
}

export function AlwaysSection() {
  return (
    <CapabilitySection
      id="s-always"
      chip={
        <SectionChip
          number="04"
          labelRo="Recepție 24/7"
          labelEn="Reception 24/7"
        />
      }
    >
      <DiagramFrame>
        <AlwaysDiagram />
      </DiagramFrame>
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi
            ro="Răspund mereu. La orice oră."
            en="I answer, always. Any hour."
          />
        </h2>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="Partea de recepție a echipei mele nu pleacă niciodată acasă: programări pe WhatsApp, telefon cu preluare automată când nimeni nu poate răspunde, reamintiri trimise la timp. Recepția ta nu mai doarme."
            en="The reception side of my team never goes home: WhatsApp booking, phone with automated pickup when no one can answer, reminders sent on time. Your front desk never sleeps."
          />
        </p>
      </div>
    </CapabilitySection>
  );
}

export function ScribeSection() {
  return (
    <CapabilitySection
      id="s-scribe"
      chip={<SectionChip number="05" labelRo="Scrib AI" labelEn="AI Scribe" />}
    >
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi
            ro="Îți scriu documentația, ca să nu-ți mai termini notele acasă."
            en="I write your documentation, so you don’t finish notes at home."
          />
        </h2>
        <p data-rv className={`${BODY} mb-3.5 max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="Ascult consultația — cu consimțământ afișat — și schițez nota direct pe formularul tău. Ți-o dau la confirmat, câmp cu câmp, între pacienți."
            en="I listen to the visit — consent displayed — and draft the note straight onto your form. I hand it to you to confirm, field by field, between patients."
          />
        </p>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-muted)`}>
          <Bi
            ro="Eu schițez, tu decizi — nu fac niciodată alegerea medicală. Tu semnezi, întotdeauna."
            en="I draft, you decide — I never make the medical call. You sign, always."
          />
        </p>
      </div>
      <DiagramFrame>
        <ScribeDiagram />
      </DiagramFrame>
    </CapabilitySection>
  );
}

export function PaperSection() {
  return (
    <CapabilitySection
      id="s-paper"
      chip={
        <SectionChip number="06" labelRo="Birocrația" labelEn="The paperwork" />
      }
    >
      <DiagramFrame>
        <PaperDiagram />
      </DiagramFrame>
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi ro="Mă ocup de hârtii." en="I take care of the paperwork." />
        </h2>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="Raportare CNAS/SIUI, facturare, bilete de trimitere — pregătite de mine, verificate și trimise cu confirmarea ta. Tot ce e în jurul actului medical. Actul medical rămâne doar al tău."
            en="CNAS/SIUI reporting, invoicing, referral letters — prepared by me, reviewed and sent with your confirmation. Everything around the medical act. The medical act itself stays yours."
          />
        </p>
      </div>
    </CapabilitySection>
  );
}

export function AskSection() {
  return (
    <CapabilitySection
      id="s-ask"
      chip={<SectionChip number="07" labelRo="Întreabă-mă" labelEn="Ask me" />}
    >
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi
            ro="Vorbește cu mine cum îți e mai ușor — scris sau cu voce."
            en="Talk to me however you like — text or voice."
          />
        </h2>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="«Cine e pacientul de la 15:00?» «A confirmat doamna Popescu?» «Cine a depășit termenul de monitorizare?» Răspund pe loc, la orice oră — despre pacienții tăi, agenda ta, activitatea ta."
            en="“Who’s my 3 p.m.?” “Did Mrs. Popescu confirm?” “Who’s overdue for monitoring?” Instant answers, any hour — about your patients, your schedule, your work."
          />
        </p>
      </div>
      <DiagramFrame>
        <AskDiagram />
      </DiagramFrame>
    </CapabilitySection>
  );
}

export function ActSection() {
  return (
    <CapabilitySection
      id="s-act"
      chip={<SectionChip number="08" labelRo="Acționez" labelEn="I act" />}
    >
      <DiagramFrame>
        <ActDiagram />
      </DiagramFrame>
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi
            ro="Execut, nu doar informez."
            en="I act — I don’t just inform."
          />
        </h2>
        <p data-rv className={`${BODY} mb-3.5 max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="Spune-mi să anulez o oră: sun pacientul, îl reprogramez în prima ta fereastră, îți actualizez calendarul. Gata — fără să ridici un deget."
            en="Tell me to cancel a slot: I call the patient, reschedule them into your next opening, update your calendar. Done — without you lifting a finger."
          />
        </p>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-muted)`}>
          <Bi
            ro="Un singur deget, de fapt: fiecare acțiune se execută doar după confirmarea ta explicită."
            en="One finger, actually: every action runs only after your explicit confirmation."
          />
        </p>
      </div>
    </CapabilitySection>
  );
}

export function CostSection() {
  return (
    <CapabilitySection
      id="s-cost"
      chip={<SectionChip number="09" labelRo="Costul" labelEn="The cost" />}
      className="mx-auto max-w-300 px-8 py-37.5"
    >
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi
            ro="Toate astea — la o fracțiune din cost."
            en="All of this — at a fraction of the cost."
          />
        </h2>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="Tot ce ar face o recepție, un scrib și un coordonator — mereu treaz, fără concedii, fără fluctuație de personal — la o fracțiune din costul acelor angajări."
            en="Everything a front desk, a scribe and a coordinator would do — always awake, no leave, no staff turnover — at a fraction of what those hires cost."
          />
        </p>
      </div>
      <DiagramFrame>
        <CostDiagram />
      </DiagramFrame>
    </CapabilitySection>
  );
}

// ── 10 · References (dark stats) ─────────────────────────────────────────────

export function RefsSection() {
  return (
    <section
      id="s-refs"
      data-reveal
      data-narr-ro={NARRATOR["s-refs"].ro}
      data-narr-en={NARRATOR["s-refs"].en}
      className="bg-ink px-8 py-22"
    >
      <div className="mx-auto max-w-300">
        <div data-rv className="mb-10">
          <SectionChip number="10" labelRo="Referințe" labelEn="References" />
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] gap-12">
          <div data-rv>
            <Stat
              value="24/7"
              labelRo="Disponibil. Fără concedii, fără pauze."
              labelEn="Available. No leave, no breaks."
            />
          </div>
          <div data-rv>
            <Stat
              value="5–10 min"
              labelRo="Economisite la fiecare pacient, doar din documentație."
              labelEn="Saved per patient, on documentation alone."
            />
          </div>
          <div data-rv>
            <Stat
              value="0"
              labelRo="Note care intră în fișă fără semnătura ta."
              labelEn="Notes entering the record without your signature."
            />
          </div>
        </div>
      </div>
    </section>
  );
}

// ── 11 · My salary (pricing) ─────────────────────────────────────────────────

function PriceCard({
  tier,
  price,
  blurbRo,
  blurbEn,
  featured = false,
  last = false,
}: {
  tier: string;
  price: string;
  blurbRo: string;
  blurbEn: string;
  featured?: boolean;
  last?: boolean;
}) {
  return (
    <div
      data-rv
      className={`relative p-9 ${last ? "" : "border-r border-[#3d3b3b]"}`}
    >
      {featured && (
        <span
          aria-hidden
          className="absolute -top-px -left-px h-3.5 w-3.5 border-t-2 border-l-2 border-(--lp-primary)"
        />
      )}
      <div className="mb-4 font-mono text-[11px] tracking-[0.06em] uppercase text-(--lp-faint)">
        {tier}
      </div>
      <div className="font-sans text-5xl font-semibold tracking-[-0.02em] text-white">
        {price}
        <span className="text-base font-normal text-(--lp-faint)">
          <Bi ro=" /lună" en=" /mo" />
        </span>
      </div>
      <p className="mt-4 mb-6 font-mono text-[13px] leading-relaxed text-(--lp-faint)">
        <Bi ro={blurbRo} en={blurbEn} />
      </p>
      <ArrowLink href="/sign-up" variant={featured ? "primary" : "light"} block>
        <Bi ro="Angajează-mă" en="Hire me" />
      </ArrowLink>
    </div>
  );
}

export function PricingSection() {
  return (
    <section
      id="s-pricing"
      data-reveal
      data-narr-ro={NARRATOR["s-pricing"].ro}
      data-narr-en={NARRATOR["s-pricing"].en}
      className="bg-[#141414] px-8 py-27.5"
    >
      <div className="mx-auto max-w-300">
        <div data-rv>
          <SectionChip number="11" labelRo="Salariul meu" labelEn="My salary" />
        </div>
        <h2
          data-split
          className="mt-7 mb-10 max-w-190 font-sans text-[clamp(30px,3.8vw,46px)] font-bold leading-[1.08] tracking-[-0.02em] text-white"
        >
          <Bi
            ro="Nu cer mult. Și nu cer niciodată mărire."
            en="I don’t ask for much. And I never ask for a raise."
          />
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(280px,1fr))] border border-[#3d3b3b]">
          <PriceCard
            tier="Starter"
            price="€149"
            blurbRo="Cabinet individual. Scrib + recepție, locul medicului titular inclus."
            blurbEn="Solo practice. Scribe + reception, owner seat included."
          />
          <PriceCard
            tier="Professional"
            price="€349"
            featured
            blurbRo="Nivelul obișnuinței zilnice. Recall complet + raportare CNAS."
            blurbEn="The daily-habit tier. Full recall loop + CNAS reporting."
          />
          <PriceCard
            tier="Premium"
            price="€599"
            last
            blurbRo="Clinici cu mai mulți medici. Toate modulele, suport prioritar."
            blurbEn="Multi-doctor clinics. Every module, priority support."
          />
        </div>
        <p
          data-rv
          className="mt-4 font-mono text-[11px] tracking-wider uppercase text-(--lp-faint)"
        >
          <Bi
            ro="Pe clinică, lunar. Fiecare medic invitat primește propriul asistent — tarif per loc, la nivelul clinicii."
            en="Per clinic, monthly. Each invited physician gets their own assistant — per-seat fee at the clinic’s tier."
          />
        </p>
      </div>
    </section>
  );
}

// ── 12 · Hire me (closing) ───────────────────────────────────────────────────

export function HireSection({
  speak,
  playName,
}: {
  speak: (ms: number) => void;
  playName: (name: string) => void;
}) {
  const lang = useLandingLang();
  // Local state on purpose: a keystroke re-renders this section only, not
  // the whole landing.
  const [name, setName] = React.useState("");
  const reacted = name.trim().length > 1;
  // Debounce the spoken name so Ava reads it once the visitor stops typing —
  // one TTS call, not one per keystroke.
  const nameTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (nameTimer.current) clearTimeout(nameTimer.current);
    },
    [],
  );

  const onNameChange = (value: string) => {
    setName(value);
    const trimmed = value.trim();
    if (trimmed.length > 1) {
      speak(700); // visual pulse when muted (no-ops once sound is on)
      if (nameTimer.current) clearTimeout(nameTimer.current);
      nameTimer.current = setTimeout(() => playName(trimmed), 600);
    }
  };

  return (
    <section
      id="s-hire"
      data-reveal
      data-narr-ro={NARRATOR["s-cta"].ro}
      data-narr-en={NARRATOR["s-cta"].en}
      data-narr-clip="s-cta"
      className="relative flex min-h-screen flex-col items-center justify-center bg-(--lp-surface) px-8 pt-35 pb-30 text-center"
    >
      <div className="relative mb-2.5 flex items-center justify-center">
        <div
          aria-hidden
          className="absolute h-90 w-90 max-w-[86vw]"
          style={{
            backgroundImage:
              "radial-gradient(var(--lp-hairline) 1.2px, transparent 1.2px)",
            backgroundSize: "9px 9px",
          }}
        />
        {/* Layout anchor for the rig's return journey (motion.ts). */}
        <div id="closing-char-slot" className="relative h-52 w-52" />
      </div>
      <h2
        data-split
        className="mt-7 mb-5 max-w-205 font-sans text-[clamp(38px,5.4vw,68px)] font-bold leading-[1.04] tracking-[-0.03em] text-(--lp-ink)"
      >
        <Bi
          ro="Mulțumesc că m-ai ascultat."
          en="Thank you for hearing me out."
        />
      </h2>
      <p data-rv className={`${BODY} mb-3 max-w-155 text-(--lp-soft)`}>
        <Bi
          ro="Dă-mi postul și promit că nu te dezamăgesc: pleci acasă la o oră normală, iar pacienții tăi se simt mai îngrijiți ca oricând."
          en="Give me the job and I promise you won’t be disappointed: you leave at a normal hour, and your patients feel more cared for than ever."
        />
      </p>
      <p
        data-rv
        className="mb-7.5 font-sans text-[22px] font-semibold tracking-[-0.01em] text-(--lp-ink)"
      >
        <Bi ro="Deci — cum îmi vei spune?" en="So — what will you name me?" />
      </p>
      <div data-rv className="flex flex-wrap justify-center gap-0">
        <input
          id="name-input"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={lang === "ro" ? "Scrie-mi numele…" : "Type my name…"}
          aria-label={lang === "ro" ? "Numele asistentului" : "Assistant name"}
          className="box-border h-13 w-60 border border-(--lp-line) bg-(--lp-surface) px-4.5 font-mono text-sm text-(--lp-ink) outline-[#005fcc] placeholder:text-(--lp-faint)"
        />
        <ArrowLink href="/sign-up" className="h-13 px-6">
          <Bi ro="Angajează-mă" en="Hire me" />
        </ArrowLink>
        <ArrowLink href="/demo" variant="ghost" className="ml-3 h-13 px-6">
          <Bi ro="Programează demo" en="Book a demo" />
        </ArrowLink>
      </div>
      <p
        id="hire-react"
        aria-live="polite"
        className="mt-5.5 min-h-5 font-mono text-[13px] text-(--lp-primary) transition-all duration-500"
        style={{
          opacity: reacted ? 1 : 0,
          transform: reacted ? "translateY(0)" : "translateY(8px)",
        }}
      >
        {/* Text mounts only once there's a name — opacity:0 alone would
            still be read by screen readers, and aria-live announces the
            appearance. min-h keeps the layout from jumping. */}
        {reacted && (
          <Bi
            ro={
              <>
                Ne-am înțeles. De azi, îmi spui{" "}
                <span className="font-semibold text-(--lp-ink)">{name.trim()}</span>.
              </>
            }
            en={
              <>
                It&rsquo;s settled. From today, you call me{" "}
                <span className="font-semibold text-(--lp-ink)">{name.trim()}</span>.
              </>
            }
          />
        )}
      </p>
      <p
        data-rv
        className="mt-9 max-w-140 font-mono text-[11px] tracking-wider uppercase text-(--lp-faint)"
      >
        <Bi
          ro="Ai o clinică? Invită fiecare medic — fiecare primește propriul asistent, cu numele lui."
          en="Running a clinic? Invite each doctor — each gets their own assistant, with their own name for it."
        />
      </p>
    </section>
  );
}

// ── Chrome ───────────────────────────────────────────────────────────────────

// RO/EN switch — lives in the footer (moved out of the nav per founder
// request). `onDark` restyles it for the dark footer while keeping the same
// square, ink-bordered language.
export function LanguageToggle({ onDark = false }: { onDark?: boolean }) {
  const lang = useLandingLang();
  const border = onDark ? "border-[#3d3b3b]" : "border-(--lp-line)";
  return (
    <div className={`flex border ${border}`}>
      {(["ro", "en"] as const).map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLandingLang(l)}
          aria-pressed={lang === l}
          aria-label={l === "ro" ? "Română" : "English"}
          className={`cursor-pointer px-3 py-1.75 font-mono text-[11px] tracking-[0.04em] uppercase transition-colors duration-150 ${
            l === "en" ? `border-l ${border}` : ""
          } ${
            lang === l
              ? onDark
                ? "bg-(--lp-surface) text-(--lp-ink)"
                : "bg-ink text-white"
              : onDark
                ? "bg-transparent text-(--lp-faint) hover:bg-[#2c2c2c]"
                : "bg-transparent text-(--lp-ink) hover:bg-(--lp-panel)"
          }`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

// Theme unknown until hydration — render nothing server-side so the active
// state never mismatches (repo convention, see user/preferences.tsx).
function useMounted() {
  return React.useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
}

// Light/dark switch — sits beside the language toggle in the footer. It
// writes the app-wide preference (theme-provider toggles `.dark` on <html>),
// which now restyles the landing itself via its --lp-* palette AND carries
// into the practice UI after sign-in. Mirrors LanguageToggle's square,
// ink-bordered layout with Sun/Moon icons.
export function ThemeToggle({ onDark = false }: { onDark?: boolean }) {
  const { theme, setTheme } = useTheme();
  const mounted = useMounted();
  const border = onDark ? "border-[#3d3b3b]" : "border-(--lp-line)";
  const options = [
    { value: "light" as Theme, label: "Luminos", icon: Sun },
    { value: "dark" as Theme, label: "Întunecat", icon: Moon },
  ];
  return (
    <div className={`flex border ${border}`}>
      {options.map(({ value, label, icon: Icon }, i) => {
        const active = mounted && theme === value;
        return (
          <button
            key={value}
            type="button"
            onClick={() => setTheme(value)}
            aria-pressed={active}
            aria-label={label}
            className={`flex cursor-pointer items-center px-3 py-2 transition-colors duration-150 ${
              i === 1 ? `border-l ${border}` : ""
            } ${
              active
                ? onDark
                  ? "bg-(--lp-surface) text-(--lp-ink)"
                  : "bg-ink text-white"
                : onDark
                  ? "bg-transparent text-(--lp-faint) hover:bg-[#2c2c2c]"
                  : "bg-transparent text-(--lp-ink) hover:bg-(--lp-panel)"
            }`}
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>
  );
}

export function LandingNav() {
  return (
    <nav className="fixed top-0 right-0 left-0 z-100 box-border flex h-16 items-center justify-between gap-4 border-b border-(--lp-hairline) bg-(--lp-nav) px-8 backdrop-blur-xl">
      <a href="#s-intro" className="flex items-center">
        <Image
          src="/assets/logo-wordmark.svg"
          alt="NeuralMed"
          width={140}
          height={26}
          preload
        />
      </a>
      <div className="max-md:hidden items-center gap-7 font-mono text-xs tracking-[0.04em] uppercase md:flex">
        <a href="#s-not" className="px-0.5 py-1 text-(--lp-ink) hover:bg-(--lp-panel)">
          <Bi ro="Ce nu sunt" en="About me" />
        </a>
        <a
          href="#s-journey"
          className="px-0.5 py-1 text-(--lp-ink) hover:bg-(--lp-panel)"
        >
          <Bi ro="Ce știu să fac" en="What I can do" />
        </a>
        <a
          href="#s-pricing"
          className="px-0.5 py-1 text-(--lp-ink) hover:bg-(--lp-panel)"
        >
          <Bi ro="Salariul meu" en="My salary" />
        </a>
      </div>
      <div className="flex items-center gap-2">
        <ArrowLink href="/demo" variant="ghost" className="px-4 py-2">
          <Bi ro="Programează demo" en="Book a demo" />
        </ArrowLink>
        <ArrowLink href="/sign-in" className="px-4 py-2">
          <Bi ro="Autentifica-te" en="Sign in" />
        </ArrowLink>
      </div>
    </nav>
  );
}

export function LandingFooter() {
  return (
    <footer className="bg-ink px-8 pt-16 pb-10">
      <div className="mx-auto max-w-300">
        <div className="flex flex-wrap items-start justify-between gap-8 border-b border-[#3d3b3b] pb-10">
          <div>
            <Image
              src="/assets/logo-wordmark.svg"
              alt="NeuralMed"
              width={140}
              height={26}
              className="mb-4"
            />
            <p className="max-w-85 font-mono text-xs leading-relaxed text-(--lp-faint)">
              <Bi
                ro="Mai mult timp cu pacientul."
                en="More time with the patient."
              />
            </p>
          </div>
          <div className="flex gap-16 font-mono text-[11px] tracking-wider uppercase">
            <div className="flex flex-col gap-2.5">
              <span className="text-(--lp-muted)">
                <Bi ro="Produs" en="Product" />
              </span>
              <a href="#s-scribe" className="text-white hover:underline">
                Scrib AI
              </a>
              <a href="#s-always" className="text-white hover:underline">
                <Bi ro="Recepție" en="Reception" />
              </a>
              <a href="#s-journey" className="text-white hover:underline">
                Recall
              </a>
              <a href="#s-paper" className="text-white hover:underline">
                <Bi ro="Raportare" en="Billing" />
              </a>
            </div>
            <div className="flex flex-col gap-2.5">
              <span className="text-(--lp-muted)">
                <Bi ro="Companie" en="Company" />
              </span>
              <a href="#s-hire" className="text-white hover:underline">
                Contact
              </a>
              <Link href="/sign-in" className="text-white hover:underline">
                <Bi ro="Autentificare" en="Sign in" />
              </Link>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 pt-6 font-mono text-[10px] tracking-wider uppercase text-(--lp-muted)">
          <span className="max-w-125">
            <Bi
              ro="Meddo este un asistent automat. Decizia clinică aparține, întotdeauna, medicului."
              en="Meddo is an automated assistant. The clinical decision always belongs to the physician."
            />
          </span>
          <div className="flex items-center gap-4">
            <ThemeToggle onDark />
            <LanguageToggle onDark />
            <span>© 2026 NEURALMED</span>
          </div>
        </div>
      </div>
    </footer>
  );
}
