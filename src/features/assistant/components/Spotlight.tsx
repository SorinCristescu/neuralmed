"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { isInAppPath } from "@/features/assistant/navigation/cards";
import {
  popoverPosition,
  waitForTarget,
  type Rect,
  type Tour,
  type TourStep,
} from "@/features/assistant/navigation/spotlight";

// The guided tour on the live UI (docs/plans/asistent-ghid-si-navigare.md, C).
// Each step opens its screen if it has one, waits for its data-doc anchor,
// scrolls it into view, dims the rest of the page and outlines it, with the
// step's text beside it. The assistant only points: the dim layer lets every
// click through, so the doctor does the clicking. A target that never shows
// up leaves the step as text, said out loud, never a silent failure.
//
// Mounted by the launcher, outside the page, so it survives the navigation
// its own steps cause and remounts with the practice (key={ctx.practiceId}).

const PAD = 4;

function useReducedMotion(): boolean {
  return React.useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
      mq?.addEventListener("change", cb);
      return () => mq?.removeEventListener("change", cb);
    },
    () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false,
    () => false,
  );
}

export function Spotlight({
  tour,
  onClose,
  onStep,
  seekTimeoutMs = 5000,
}: {
  tour: Tour;
  onClose: () => void;
  /** Each step as it starts: the launcher narrates it when sound is on. */
  onStep?: (index: number, step: TourStep) => void;
  /** How long a step waits for its target before falling back to text. */
  seekTimeoutMs?: number;
}) {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
  const [index, setIndex] = React.useState(0);
  const [state, setState] = React.useState<{ index: number; status: "seeking" | "found" | "missing" | "text" }>({
    index: 0,
    status: "seeking",
  });
  const [rect, setRect] = React.useState<Rect | null>(null);
  const [size, setSize] = React.useState({ width: 320, height: 160 });
  const targetRef = React.useRef<Element | null>(null);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);

  const step = tour.steps[index];
  const status = !step?.target ? "text" : state.index === index ? state.status : "seeking";
  const last = index === tour.steps.length - 1;

  const measure = React.useCallback(() => {
    const el = targetRef.current;
    if (!el) return setRect(null);
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + 2 * PAD, height: r.height + 2 * PAD });
  }, []);

  // Open the step's screen, then find its target.
  React.useEffect(() => {
    if (!step) return;
    let live = true;
    targetRef.current = null;
    if (step.href && isInAppPath(step.href) && step.href !== `${location.pathname}${location.search}`) {
      router.push(step.href);
    }
    onStep?.(index, step);
    if (!step.target) return measure();
    void waitForTarget(step.target, seekTimeoutMs).then((el) => {
      if (!live) return;
      targetRef.current = el;
      if (el) el.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
      measure();
      setState({ index, status: el ? "found" : "missing" });
    });
    return () => {
      live = false;
    };
    // onStep is the launcher's narration: a new callback identity must not
    // restart the step.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, step, router, measure, reducedMotion, seekTimeoutMs]);

  // Follow the target as the page scrolls, resizes or reflows.
  React.useEffect(() => {
    if (status !== "found") return;
    const el = targetRef.current;
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    const ro = typeof ResizeObserver !== "undefined" && el ? new ResizeObserver(measure) : null;
    if (ro && el) ro.observe(el);
    return () => {
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      ro?.disconnect();
    };
  }, [status, measure]);

  // Keyboard: Esc closes, focus moves to the popover on every step.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  React.useLayoutEffect(() => {
    const el = popoverRef.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const r = el.getBoundingClientRect();
    if (r.width && r.height && (r.width !== size.width || r.height !== size.height)) {
      setSize({ width: r.width, height: r.height });
    }
  }, [index, status, size.width, size.height]);

  if (!step || typeof document === "undefined") return null;

  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const pos = popoverPosition(status === "found" ? rect : null, size, viewport);
  const titleId = "nm-spotlight-title";

  return createPortal(
    <>
      {status === "found" && rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed z-[60] outline-2 outline-primary"
          style={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
            // The dim is the hole's own shadow: everything but the target
            // darkens, and clicks still reach the page underneath.
            boxShadow: "0 0 0 9999px rgb(0 0 0 / 0.45)",
            transition: reducedMotion ? undefined : "top 150ms ease-out, left 150ms ease-out, width 150ms ease-out, height 150ms ease-out",
          }}
        />
      ) : null}

      <div
        ref={popoverRef}
        role="dialog"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="fixed z-[61] grid w-80 max-w-[calc(100vw-2rem)] gap-3 border border-border bg-background p-4 outline-none"
        style={{ top: pos.top, left: pos.left }}
      >
        <div className="flex items-start justify-between gap-3">
          <p id={titleId} className="font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
            Pasul {index + 1} din {tour.steps.length} · {tour.title}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Închide ghidul"
            className="-mt-1 flex size-6 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
          >
            ✕
          </button>
        </div>

        <p className="text-sm text-foreground">{step.text}</p>
        {status === "seeking" ? (
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Caut pe ecran…</p>
        ) : status === "missing" ? (
          <p className="text-xs text-muted-foreground">Nu găsesc acest element pe ecranul curent. Urmați indicația de mai sus.</p>
        ) : null}

        <div className="flex items-center justify-between gap-2">
          {tour.docsHref && isInAppPath(tour.docsHref) ? (
            <Link href={tour.docsHref} className="font-mono text-[11px] uppercase tracking-[0.04em] text-primary hover:underline">
              Documentație
            </Link>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <NMButton type="button" variant="ghost" size="sm" disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
              Înapoi
            </NMButton>
            <NMButton type="button" size="sm" onClick={() => (last ? onClose() : setIndex((i) => i + 1))}>
              {last ? "Gata" : "Următorul"}
            </NMButton>
          </div>
        </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {`Pasul ${index + 1} din ${tour.steps.length}. ${step.text}`}
      </p>
    </>,
    document.body,
  );
}
