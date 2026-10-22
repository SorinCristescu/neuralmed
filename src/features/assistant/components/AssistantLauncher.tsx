"use client";

import * as React from "react";
import dynamic from "next/dynamic";

import { getMyAssistantConfig } from "@/features/assistant/server/configActions";
import type { AssistantConfig } from "@/features/assistant/server/config";
import { onAssistantConfig } from "@/features/assistant/config-events";
import { AssistantPanel } from "@/features/assistant/components/AssistantPanel";
import { AssistantWake } from "@/features/assistant/components/AssistantWake";
import { Spotlight } from "@/features/assistant/components/Spotlight";
import type { Tour } from "@/features/assistant/navigation/spotlight";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// One string for both the tooltip and the button's accessible name. The
// member names their own assistant (config.assistantName) — the hint follows
// that name rather than hard-coding one, so the button and the greeting the
// panel opens with refer to the same assistant.
const launcherHint = (assistantName: string) =>
  `Deschide o conversație cu ${assistantName}`;

// Persistent assistant launcher (TASK-102): a floating button mounted in the
// (practice) layout for physicians, so the assistant is reachable from every
// page. When the member chose continuous mode (TASK-106), the on-device wake
// engine arms alongside it — a wake opens the panel.
//
// The button wears the NeuralMed mark — the same MorphingLogo that plays the character on
// the landing page, so the assistant has one face across the product. Here it
// rests on the mark's first frame and animates only on hover (startAnimation),
// so no clinical page carries a permanently moving object in its corner.
//
// Code-split (performance budget, TASK-080): the mark pulls GSAP +
// MorphSVGPlugin, and this launcher mounts on EVERY practice page. Loading it
// statically would put an animation library in the shell bundle of pages that
// never show it moving. ssr:false because the animation is client-only anyway.
const MorphingLogo = dynamic(
  () => import("@/components/brand/morphing-logo").then((m) => m.MorphingLogo),
  {
    ssr: false,
    // Holds the mark's footprint so the button does not resize on load.
    loading: () => <span className="block h-8 w-8" aria-hidden />,
  },
);

export function AssistantLauncher() {
  const [open, setOpen] = React.useState(false);
  const [hovered, setHovered] = React.useState(false);
  const [config, setConfig] = React.useState<AssistantConfig | null>(null);
  // The guided tour in progress. It lives here, beside the panel, so it
  // survives the screens its steps open; closing the panel ends it.
  const [running, setRunning] = React.useState<{ tour: Tour; narrate: boolean } | null>(null);
  const tour = running?.tour ?? null;

  // Narration: each step read from the docs by the server (GET
  // /api/assistant/tts?doc=…), only when the doctor had the voice on. One
  // voice at a time: a new step, closing the tour or unmounting stops it.
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const stopNarration = React.useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
  }, []);
  React.useEffect(() => stopNarration, [stopNarration]);
  const narrateStep = React.useCallback(
    (index: number) => {
      stopNarration();
      const doc = running?.narrate ? running.tour.doc : undefined;
      if (!doc) return;
      const query = new URLSearchParams({ doc: doc.slug, walk: String(doc.index), step: String(index) });
      const audio = new Audio(`/api/assistant/tts?${query}`);
      audioRef.current = audio;
      // A blocked autoplay or a failed synthesis leaves the step on screen.
      void audio.play().catch(() => undefined);
    },
    [running, stopNarration],
  );
  const endTour = React.useCallback(() => {
    stopNarration();
    setRunning(null);
  }, [stopNarration]);

  React.useEffect(() => {
    let live = true;
    void getMyAssistantConfig()
      .then((c) => live && setConfig(c))
      .catch(() => undefined);
    // A save in Setări renames the assistant here too, without a reload.
    const off = onAssistantConfig((c) => live && setConfig(c));
    return () => {
      live = false;
      off();
    };
  }, []);

  // The config arrives a tick after mount and the button works before then,
  // so the fallback is the generic noun — never a guessed name, which would
  // flash a different assistant's name and then rename itself.
  const hint = launcherHint(config?.assistantName ?? "asistentul");

  return (
    <>
      {config?.activationMode === "continuous" && (
        <AssistantWake
          assistantName={config.assistantName}
          onWake={() => setOpen(true)}
        />
      )}
      {/* config feeds the panel's opening greeting (name + honorific); it is
          already fetched here for the wake engine, so the panel does not pay
          a second round trip. */}
      {open && (
        <AssistantPanel
          onClose={() => {
            setOpen(false);
            endTour();
          }}
          config={config}
          onTour={(t, { narrate }) => {
            stopNarration();
            setRunning({ tour: t, narrate });
          }}
          collapsed={tour !== null}
        />
      )}
      {open && tour && <Spotlight key={tour.title} tour={tour} onClose={endTour} onStep={narrateStep} />}
      {/* The provider lives in the practice layout, one for the whole shell. */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            onClick={() => setOpen((o) => !o)}
            // Hover in React rather than CSS: it drives a prop, not a class.
            // focus/blur mirror it so a keyboard user sees the same thing.
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onFocus={() => setHovered(true)}
            onBlur={() => setHovered(false)}
            // The label matches the tooltip, so pointer and screen-reader users
            // are told the same thing rather than two different things.
            aria-label={open ? "Închide asistentul" : hint}
            className="fixed bottom-4 right-4 z-50 flex h-12 w-12 items-center justify-center border border-primary bg-primary text-white shadow-md transition-colors hover:bg-primary-strong"
          >
            {open ? (
              "✕"
            ) : (
              // One mark, two states: it holds the bare orb (logo-start) at
              // rest and morphs only under the pointer, so no clinical page
              // carries a permanently moving object in its corner. White so
              // it reads on the indigo button.
              <MorphingLogo
                size={32}
                color="#ffffff"
                startAnimation={hovered}
                className="block"
              />
            )}
          </button>
        </TooltipTrigger>
        {/* Left: the button is pinned to the bottom-right corner, so any
            other side would open off-screen. Suppressed while the panel is
            open — the panel itself is the answer to "what is this". */}
        {!open && (
          <TooltipContent side="left" sideOffset={8}>
            {hint}
          </TooltipContent>
        )}
      </Tooltip>
    </>
  );
}
