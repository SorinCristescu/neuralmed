import * as React from "react";
import { gsap } from "gsap";

// Bilingual SVG text split into pieces, so a timeline can write it out: by
// character for typing, by word for speech or a streamed answer. Each language
// keeps its own <tspan data-l>, and landing.css hides the other one, so the
// pieces of both languages are in the DOM and `writeOn` staggers each
// language on its own clock.
//
// Pieces fade with fill-opacity: Chrome ignores `opacity` on a <tspan>.

export function ChunkedText({
  ro,
  en,
  by,
}: {
  ro: string;
  en: string;
  by: "char" | "word";
}) {
  const split = (s: string) => (by === "char" ? [...s] : s.split(/(?<= )/));
  return (
    <>
      <tspan data-l="ro">
        {split(ro).map((c, i) => (
          <tspan key={i} data-ch>
            {c}
          </tspan>
        ))}
      </tspan>
      <tspan data-l="en" lang="en">
        {split(en).map((c, i) => (
          <tspan key={i} data-ch>
            {c}
          </tspan>
        ))}
      </tspan>
    </>
  );
}

/** Hides every piece under `root` (the start of a write-on). */
export function blankText(root: Element) {
  gsap.set(root.querySelectorAll("[data-ch]"), { fillOpacity: 0 });
}

/**
 * Writes the pieces under `root` in at `at`, in document order (a title, then
 * the line under it), both languages in parallel.
 */
export function writeOn(
  tl: gsap.core.Timeline,
  root: Element,
  at: number,
  each: number,
) {
  for (const lang of ["ro", "en"]) {
    const pieces = root.querySelectorAll(`[data-l="${lang}"] [data-ch]`);
    if (pieces.length) {
      tl.to(pieces, { fillOpacity: 1, duration: 0.12, ease: "none", stagger: each }, at);
    }
  }
}
