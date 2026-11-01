"use client";

import * as React from "react";
import { Maximize2, X } from "lucide-react";
import { Hint } from "@/components/ui/hint";

// The screenshot frame: DS border, and a click opens it full-screen so the
// reader can see the details. Escape or a click closes it.
export function EcranFrame({ alt, children }: { alt: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <Hint text="Măriți captura de ecran">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Mărește: ${alt}`}
          className="group relative block w-full cursor-zoom-in border border-border bg-background text-left"
        >
          {children}
          <span className="absolute right-2 top-2 flex size-7 items-center justify-center border border-border bg-background opacity-0 transition-opacity group-hover:opacity-100">
            <Maximize2 aria-hidden className="size-3.5" />
          </span>
        </button>
      </Hint>
      {open ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={alt}
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/80 p-4 sm:p-10"
        >
          <button
            type="button"
            aria-label="Închide"
            className="absolute right-4 top-4 flex size-9 items-center justify-center border border-white/40 bg-black text-white"
          >
            <X aria-hidden className="size-4" />
          </button>
          <div className="w-full max-w-[1600px] border border-white/30 bg-background">{children}</div>
        </div>
      ) : null}
    </>
  );
}
