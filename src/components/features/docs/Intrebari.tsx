import * as React from "react";
import { Hint } from "@/components/ui/hint";

// <Intrebari> / <Intrebare intrebare="…">: frequent problems, folded. Native
// <details>, so it works without JavaScript and is found by the browser's
// find-in-page.
export function Intrebari({ children }: { children: React.ReactNode }) {
  return <div className="not-prose my-6 grid border-t border-border-muted">{children}</div>;
}

export function Intrebare({
  intrebare,
  children,
}: {
  intrebare: string;
  children: React.ReactNode;
}) {
  return (
    <details className="group border-b border-border-muted">
      <Hint text="Arătați sau ascundeți răspunsul" align="start">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3 font-sans text-[15px] font-semibold text-foreground hover:text-primary [&::-webkit-details-marker]:hidden">
          {intrebare}
          <span
            aria-hidden
            className="font-mono text-base text-muted-foreground transition-transform duration-150 group-open:rotate-45"
          >
            +
          </span>
        </summary>
      </Hint>
      <div className="nm-docs-prose pb-4 text-sm">{children}</div>
    </details>
  );
}
