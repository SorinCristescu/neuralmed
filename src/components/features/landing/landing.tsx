"use client";

import * as React from "react";

import { AssistantCapabilitiesSection } from "@/components/features/marketing/pages/assistant-extras";
import { CharacterRig } from "./character";
import { useLandingMotion } from "./motion";
import {
  ActSection,
  AlwaysSection,
  AskSection,
  CostSection,
  HeroSection,
  HireSection,
  JourneySection,
  NotSection,
  PaperSection,
  RefsSection,
  ScribeSection,
  ScrollCue,
} from "./sections";

// The assistant-virtual story (docs/NeuralMed-Landing-Page-&-Application):
// the assistant applies for a job at your practice. Lives inside the shared
// MarketingShell (palette, language, chrome); sound is a DOM attribute on
// this root and motion.ts drives the choreography.

export function Landing() {
  const rootRef = React.useRef<HTMLDivElement>(null);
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
    <div ref={rootRef} data-sound="off">
      <CharacterRig />
      <HeroSection onToggleSound={toggleSound} />
      <NotSection />
      <JourneySection />
      <AlwaysSection />
      <ScribeSection />
      <PaperSection />
      <AskSection />
      <ActSection />
      <AssistantCapabilitiesSection />
      <CostSection />
      <RefsSection />
      <HireSection speak={motion.speak} playName={motion.playName} />
      <ScrollCue />
    </div>
  );
}
