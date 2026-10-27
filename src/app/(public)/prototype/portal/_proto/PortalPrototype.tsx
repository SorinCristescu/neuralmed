"use client";

// PROTOTYPE (#81), throwaway: three variants of the patient portal on one
// route, switched with ?variant=A|B|C (floating bar or ← →), shown in a phone,
// tablet or desktop frame with ?frame=auto|phone|tablet|desktop. The app sizes
// itself from its own width, so the frames show the real phone layout even on
// a laptop.

import * as React from "react";
import { useRouter } from "next/navigation";

import { cn } from "@/lib/utils";

import "./portal.css";

import { Overlay, renderSheet } from "./screens";
import { StoreProvider } from "./store";
import { App, registerSheets } from "./ui";
import { VARIANTS } from "./variants";

registerSheets(renderSheet);

const FRAMES = [
  { key: "auto", label: "Auto" },
  { key: "phone", label: "Telefon" },
  { key: "tablet", label: "Tabletă" },
  { key: "desktop", label: "Desktop" },
] as const;
type Frame = (typeof FRAMES)[number]["key"];

export function PortalPrototype({ initialVariant, initialFrame }: { initialVariant: string; initialFrame: string }) {
  const router = useRouter();
  const [variant, setVariant] = React.useState(VARIANTS.some((v) => v.key === initialVariant) ? initialVariant : "B");
  const [frame, setFrame] = React.useState<Frame>(FRAMES.some((f) => f.key === initialFrame) ? (initialFrame as Frame) : "auto");
  const v = VARIANTS.find((x) => x.key === variant)!;

  const update = React.useCallback(
    (next: { variant?: string; frame?: Frame }) => {
      const nv = next.variant ?? variant;
      const nf = next.frame ?? frame;
      setVariant(nv);
      setFrame(nf);
      router.replace(`/prototype/portal?variant=${nv}&frame=${nf}`, { scroll: false });
    },
    [variant, frame, router],
  );
  const cycle = React.useCallback(
    (d: number) => {
      const i = VARIANTS.findIndex((x) => x.key === variant);
      update({ variant: VARIANTS[(i + d + VARIANTS.length) % VARIANTS.length].key });
    },
    [variant, update],
  );

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = document.activeElement;
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || (el instanceof HTMLElement && el.isContentEditable)) return;
      if (e.key === "ArrowLeft") cycle(-1);
      if (e.key === "ArrowRight") cycle(1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cycle]);

  const framed = frame === "phone" || frame === "tablet";
  return (
    <div className={cn("flex h-svh w-full flex-col", framed && "items-center justify-center bg-surface-deep p-4 pb-20")}>
      <div
        className={cn(
          "relative overflow-hidden",
          frame === "auto" && "h-full w-full",
          frame === "desktop" && "h-full w-full min-w-[1100px]",
          frame === "phone" && "h-[min(844px,100%)] w-[390px] border-[10px] border-ink",
          frame === "tablet" && "h-[min(1100px,100%)] w-[min(820px,100%)] border-[10px] border-ink",
        )}
      >
        {/* Keyed on the variant: each organises the tabs its own way. */}
        <StoreProvider key={variant} tabs={v.tabs}>
          <App tabs={v.tabs} render={v.render} titleOf={v.titleOf} overlay={<Overlay />} />
        </StoreProvider>
      </div>

      {/* The prototype's own bar: not part of the design under review. */}
      <div className="fixed bottom-3 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-1 rounded-full bg-[#ff2d87] p-1 font-mono text-[11px] text-white shadow-xl">
        <button type="button" onClick={() => cycle(-1)} className="rounded-full px-3 py-1.5 hover:bg-white/20" aria-label="Varianta anterioară">
          ←
        </button>
        <span className="px-1 font-semibold">
          {v.key} · {v.name}
        </span>
        <button type="button" onClick={() => cycle(1)} className="rounded-full px-3 py-1.5 hover:bg-white/20" aria-label="Varianta următoare">
          →
        </button>
        <span className="mx-1 h-4 w-px bg-white/40" />
        {FRAMES.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => update({ frame: f.key })}
            className={cn("hidden rounded-full px-2.5 py-1.5 sm:block", frame === f.key ? "bg-white text-[#ff2d87]" : "hover:bg-white/20")}
          >
            {f.label}
          </button>
        ))}
      </div>
    </div>
  );
}
