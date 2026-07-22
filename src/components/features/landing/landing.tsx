"use client";

import * as React from "react";

import { CharacterRig } from "./character";
import { useLandingLang } from "./lang-store";
import { useLandingMotion } from "./motion";
import {
  ActSection,
  AlwaysSection,
  AskSection,
  CostSection,
  HeroSection,
  HireSection,
  JourneySection,
  LandingFooter,
  LandingNav,
  NotSection,
  PaperSection,
  PricingSection,
  RefsSection,
  ScribeSection,
  ScrollCue,
} from "./sections";

import "./landing.css";

// The Meddo landing (docs/NeuralMed-Landing-Page-&-Application): the
// assistant applies for a job at your practice. Theme-aware via the scoped
// --lp-* palette in landing.css (light + `.dark` overrides, flipped by the
// footer Sun/Moon toggle). Language and sound are DOM attributes on this
// root; landing.css switches the copy, motion.ts drives the choreography.

export function Landing() {
  const rootRef = React.useRef<HTMLDivElement>(null);
  const lang = useLandingLang();
  const motion = useLandingMotion(rootRef);

  // Imperative, like the artifact: sound is a DOM attribute consumed by CSS
  // (bar tempo + button label swap). No React state — a toggle must not
  // re-render twelve sections, and the name input state lives in
  // HireSection for the same reason.
  const toggleSound = () => {
    const root = rootRef.current;
    if (!root) return;
    const on = root.getAttribute("data-sound") !== "on";
    root.setAttribute("data-sound", on ? "on" : "off");
    motion.setSound(on);
  };

  return (
    <div
      id="meddo-root"
      ref={rootRef}
      data-lang={lang}
      data-sound="off"
      className="bg-(--lp-bg) text-(--lp-ink)"
      style={{ overflowX: "clip" }}
    >
      <CharacterRig />
      <LandingNav />
      <main>
        <HeroSection onToggleSound={toggleSound} />
        <NotSection />
        <JourneySection />
        <AlwaysSection />
        <ScribeSection />
        <PaperSection />
        <AskSection />
        <ActSection />
        <CostSection />
        <RefsSection />
        <PricingSection />
        <HireSection speak={motion.speak} playName={motion.playName} />
      </main>
      <LandingFooter />
      <ScrollCue />
    </div>
  );
}
