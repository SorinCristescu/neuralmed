import * as React from "react";

import { AssistantAct } from "../marketing/illustrations/assistant-act";
import { AssistantAsk } from "../marketing/illustrations/assistant-ask";
import { useLandingLang } from "./lang-store";
import { ArrowLink, Bi, DiagramFrame, SectionChip, Stat } from "./primitives";
import { NARRATOR, type NarratedSectionId } from "./voice-lines";

// The assistant's page, after the design artifact (NeuralMed Landing.dc.html —
// RO primary, EN secondary). Ava speaks as the PHYSICIAN'S assistant applying
// for the job: hero, what-I'm-not FIRST (brand: honesty before capability),
// ask me, I act (always after your confirmation), what you can ask, safety,
// and the closing "name me" moment. She never talks to patients
// (src/features/assistant/server/agent.ts), so reception, scribe and paperwork
// live on their own pages. Animation hooks (data-reveal / data-split / data-rv)
// are consumed by motion.ts.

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
        className ?? "mx-auto max-w-300 min-h-screen items-center px-8 pt-37.5"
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
          labelRo="Asistent virtual"
          labelEn="Virtual assistant"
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
              Bună ziua, sunt{" "}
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
          ro="Sau cum alegeți să-mi spuneți. Candidez la postul de asistent al dumneavoastră în NeuralMed: mă întrebați despre agendă și pacienți, în scris sau cu voce, și vă răspund pe loc. Derulați — mă prezint pe scurt."
          en="Or whatever you’d like to call me. I’m applying to be your assistant in NeuralMed: ask me about your schedule and patients, by text or voice, and I answer on the spot. Scroll — let me introduce myself."
        />
      </p>
      <div data-rv className="flex flex-col items-center gap-6.5">
        <div className="flex flex-wrap items-center justify-center gap-3">
          <ArrowLink href="/contact#demo" variant="primary" className="px-4.5 py-3">
            <Bi ro="Solicitați acces la demo" en="Get demo access" />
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
            <Bi ro="Porniți sunetul" en="Turn sound on" />
          </span>
          <span data-snd="on">
            <Bi ro="Sunet pornit — vă vorbesc" en="Sound on — I’m speaking" />
          </span>
        </button>
        </div>
        <span className="max-w-150 font-mono text-xs leading-relaxed text-(--lp-muted)">
          <Bi
            ro="Asistent automat, nu o persoană. Lucrez doar pentru medic; nu vorbesc cu pacienții."
            en="An automated assistant, not a person. I work for the physician only; I don’t talk to patients."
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
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-1.5 pt-5 pb-6.5 font-mono text-xs tracking-[0.06em] uppercase text-(--lp-muted)"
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
            ro="Înainte să vă spun ce nu fac."
            en="Before I tell you what I don’t."
          />
        </h2>
        <div className="border-l border-dashed border-(--lp-hairline) pl-12">
          <p data-rv className={`${BODY} mb-4 text-(--lp-ink)`}>
            <Bi
              ro="Nu pun diagnostice. Nu recomand tratamente. Nu iau nicio decizie clinică. Nu sun și nu scriu pacienților singură."
              en="I don’t diagnose. I don’t recommend treatment. I make no clinical decision. I don’t call or write to patients on my own."
            />
          </p>
          <p data-rv className={`${BODY} text-(--lp-muted)`}>
            <Bi
              ro="Orice schimbare pe care v-o propun se face doar după ce apăsați „Confirmă”. Și oricât de fermecătoare aș fi, sunt un asistent automat."
              en="Any change I propose happens only after you press “Confirm”. And however charming I get: I’m an automated assistant."
            />
          </p>
        </div>
      </div>
    </section>
  );
}

// ── 03–04 · Ask me, I act ─────────────────────────────────────────────────────

export function AskSection() {
  return (
    <CapabilitySection
      id="s-ask"
      chip={<SectionChip number="03" labelRo="Întrebați-mă" labelEn="Ask me" />}
    >
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi
            ro="Întrebați-mă orice despre pacienții și agenda dumneavoastră."
            en="Ask me anything about your patients and your schedule."
          />
        </h2>
        <p data-rv className={`${BODY} mb-3.5 max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="În scris sau cu voce, inclusiv cu cuvântul de activare. «Cine e pacientul de la 15:00?» «A confirmat doamna Popescu?» «Ce alergii are acest pacient?» «Cine n-a mai venit la control de șase luni?» Răspunsul apare pe măsură ce îl scriu."
            en="By text or voice, wake word included. “Who’s my 3 p.m.?” “Did Mrs. Popescu confirm?” “What allergies does this patient have?” “Who hasn’t been back for a check-up in six months?” The answer appears as I write it."
          />
        </p>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-muted)`}>
          <Bi
            ro="Pe fișa unui pacient, „acest pacient” este cel de pe ecran. Îl găsesc și fără diacritice sau cu numele în altă ordine; dacă sunt doi cu același nume, vi-i arăt pe amândoi."
            en="On a patient's record, “this patient” is the one on screen. I find them without diacritics or with the names swapped; if two share a name, I show you both."
          />
        </p>
      </div>
      <DiagramFrame enlarge={false}>
        <AssistantAsk />
      </DiagramFrame>
    </CapabilitySection>
  );
}

export function ActSection() {
  return (
    <CapabilitySection
      id="s-act"
      chip={<SectionChip number="04" labelRo="Acționez" labelEn="I act" />}
    >
      <DiagramFrame enlarge={false}>
        <AssistantAct />
      </DiagramFrame>
      <div>
        <h2 data-split className={`${H2} mb-5`}>
          <Bi
            ro="Eu vă propun. Dumneavoastră confirmați."
            en="I propose. You confirm."
          />
        </h2>
        <p data-rv className={`${BODY} mb-3.5 max-w-130 text-(--lp-soft)`}>
          <Bi
            ro="Spuneți-mi să mut o programare: vă găsesc prima oră liberă și vă arăt propunerea. Apăsați „Confirmă”, calendarul se actualizează, iar pacientul primește e-mailul de mutare."
            en="Tell me to move an appointment: I find your next free slot and show you the proposal. Press “Confirm” and the calendar updates, and the patient gets the change e-mail."
          />
        </p>
        <p data-rv className={`${BODY} max-w-130 text-(--lp-muted)`}>
          <Bi
            ro="Apăsați „Renunță” și nu se schimbă nimic. La fel pentru programări noi, anulări și Nota de la medic."
            en="Press “Cancel” and nothing changes. The same goes for new bookings, cancellations and the Physician's note."
          />
        </p>
      </div>
    </CapabilitySection>
  );
}

// ── 06 · Safety (dark band) ──────────────────────────────────────────────────
// Replaces the old "references" stats (24/7, 5–10 min), which had no source.
// Every line here is a property of the assistant's code (tools.read.ts,
// AssistantPanel.tsx, limits.ts, the eval set in CI).

export function SafetySection() {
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
          <SectionChip number="06" labelRo="Siguranță" labelEn="Safety" />
        </div>
        <h2
          data-split
          className="mb-12 max-w-190 font-sans text-[clamp(30px,3.8vw,46px)] font-bold leading-[1.08] tracking-[-0.02em] text-white"
        >
          <Bi ro="Știu doar ce trebuie." en="I only know what I need to." />
        </h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-12">
          <div data-rv>
            <Stat
              value="0"
              labelRo="date de contact sau de identitate trimise modelului AI"
              labelEn="contact or identity details sent to the AI model"
            />
          </div>
          <div data-rv>
            <Stat
              value="Doar"
              labelRo="pacienții dumneavoastră: nu văd pacienții altui medic"
              labelEn="your patients: I can't see another physician's patients"
            />
          </div>
          <div data-rv>
            <Stat
              value="Pe ecran"
              labelRo="răspunsurile clinice; citirea cu voce tare o porniți dumneavoastră, din profil"
              labelEn="clinical answers; reading aloud is something you turn on, in your profile"
            />
          </div>
          <div data-rv>
            <Stat
              value="Testată"
              labelRo="pe un set de întrebări, la fiecare actualizare"
              labelEn="against a question set, on every update"
            />
          </div>
        </div>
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
          ro="Vă mulțumesc că m-ați ascultat."
          en="Thank you for hearing me out."
        />
      </h2>
      <p data-rv className={`${BODY} mb-3 max-w-155 text-(--lp-soft)`}>
        <Bi
          ro="Dați-mi postul și vă promit că nu vă dezamăgesc: plecați acasă la o oră normală, iar pacienții dumneavoastră se simt mai bine îngrijiți ca oricând."
          en="Give me the job and I promise you won’t be disappointed: you leave at a normal hour, and your patients feel more cared for than ever."
        />
      </p>
      <p
        data-rv
        className="mb-7.5 font-sans text-[22px] font-semibold tracking-[-0.01em] text-(--lp-ink)"
      >
        <Bi ro="Deci — cum îmi veți spune?" en="So — what will you name me?" />
      </p>
      <div data-rv className="flex flex-wrap justify-center gap-0">
        <input
          id="name-input"
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          placeholder={lang === "ro" ? "Scrieți-mi numele…" : "Type my name…"}
          aria-label={lang === "ro" ? "Numele asistentului" : "Assistant name"}
          className="box-border h-13 w-60 border border-(--lp-line) bg-(--lp-surface) px-4.5 font-mono text-sm text-(--lp-ink) outline-[#005fcc] placeholder:text-(--lp-faint)"
        />
        <ArrowLink href="/sign-up" className="h-13 px-6">
          <Bi ro="Creați contul cabinetului" en="Create your practice account" />
        </ArrowLink>
        <ArrowLink href="/contact#demo" variant="ghost" className="ml-3 h-13 px-6">
          <Bi ro="Solicitați acces la demo" en="Get demo access" />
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
                Ne-am înțeles. De azi, îmi spuneți{" "}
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
        className="mt-9 max-w-140 font-mono text-[13px] leading-relaxed text-(--lp-muted)"
      >
        <Bi
          ro="Fiecare medic din cabinet are propriul asistent, cu numele ales de el. Asistentul este inclus în toate planurile."
          en="Every physician in the practice gets their own assistant, with the name they choose. The assistant is in every plan."
        />
      </p>
    </section>
  );
}
