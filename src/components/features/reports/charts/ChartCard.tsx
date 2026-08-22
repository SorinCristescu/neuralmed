import * as React from "react";

import { cn } from "@/lib/utils";

// DS card for a chart: flat, hairline border, mono uppercase title, optional
// header slot (the bar chart's series toggles live there).
export function ChartCard({
  title,
  description,
  header,
  children,
  className,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  header?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("relative border border-border-muted bg-card", className)}>
      <span aria-hidden className="absolute -top-px -left-px h-3.5 w-3.5 border-t-2 border-l-2 border-primary" />
      <div className="flex flex-col items-stretch border-b border-border-muted sm:flex-row">
        <div className="grid flex-1 gap-1 px-6 py-5">
          <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-foreground">
            {title}
          </h3>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {header}
      </div>
      <div className="px-3 pt-4 pb-3 sm:px-6">{children}</div>
    </section>
  );
}

export function Empty({ children = "Nu există date în perioada selectată." }: { children?: React.ReactNode }) {
  return (
    <p className="flex h-56 items-center justify-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
      {children}
    </p>
  );
}
