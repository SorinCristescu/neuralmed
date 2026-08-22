import * as React from "react";

import { MorphingLogo } from "@/components/brand/morphing-logo";

// The NeuralMed character = the animated NeuralMed mark (MorphingLogo), which
// morphs through the three brand logo phases as it "speaks". The rig here
// owns only the STAGE: the fixed container motion.ts flies across the page
// (hero → dock → closing), the white dock plate, and the narrator caption.
// The mark ships hidden (opacity 0) because the server can't know the
// viewport — the first ticker frame places #char-rig at its real position
// on the hero slot and reveals it, so there is no hydration jump. Speaking
// tempo reaches the mark through its own data-speaking attribute, which
// motion.ts writes (scroll narrator + sound toggle).

export function CharacterRig() {
  return (
    <>
      <div
        id="char-rig"
        aria-hidden
        className="pointer-events-none fixed top-0 left-0 z-40 h-80 w-80 will-change-transform"
        style={{
          opacity: 0,
          transform:
            "translate(calc(50vw - 160px), calc(30vh - 160px)) scale(1)",
        }}
      >
        <div
          id="dock-plate"
          className="absolute top-0 left-0 h-70 w-70  opacity-0 transition-opacity duration-300"
        />
        {/* The landing character is the animation — it runs from the moment
            the page loads, unlike the launcher which only animates on hover. */}
        <MorphingLogo
          size={320}
          startAnimation
          className="relative block overflow-visible"
        />
      </div>

      {/* Narrator caption in the dock — motion.ts swaps the text per
          section and re-draws the dashed line. */}
      {/* <div
        id="dock-caption"
        aria-hidden
        className="pointer-events-none fixed right-16 bottom-42 z-30 max-w-75 text-right opacity-0 transition-opacity duration-400"
      >
        <div className="inline-block border border-dashed border-(--lp-hairline) bg-(--lp-surface) px-3.5 py-2.5 font-mono text-[11px] leading-relaxed tracking-wider uppercase text-(--lp-soft)">
          <span id="narr-ro" data-l="ro" />
          <span id="narr-en" data-l="en" />
        </div>
        <div
          id="dock-line"
          className="mt-2.5 ml-auto h-px w-0 border-t border-dashed border-(--lp-hairline)"
        />
      </div> */}
    </>
  );
}
