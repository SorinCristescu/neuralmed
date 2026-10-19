"use client";

import { AnchorProvider, TOCItem, type TOCItemType } from "fumadocs-core/toc";

import { cn } from "@/lib/utils";

// "Pe această pagină": the page's headings, the one in view marked in indigo.
// Fumadocs' headless TOC tracks the active heading; the look is ours.
export function DocsToc({ toc }: { toc: TOCItemType[] }) {
  const items = toc.filter((item) => item.depth >= 2 && item.depth <= 3);
  if (items.length === 0) return null;
  return (
    <AnchorProvider toc={items}>
      <div className="grid gap-2">
        <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Pe această pagină
        </p>
        <ul className="grid gap-px border-l border-border-muted">
          {items.map((item) => (
            <li key={item.url}>
              <TOCItem
                href={item.url}
                className={cn(
                  "-ml-px block border-l-2 border-transparent py-1 pr-2 text-[13px] leading-snug text-muted-foreground transition-colors duration-150",
                  "hover:text-foreground data-[active=true]:border-primary data-[active=true]:text-primary",
                  item.depth === 3 ? "pl-6" : "pl-3",
                )}
              >
                {item.title}
              </TOCItem>
            </li>
          ))}
        </ul>
      </div>
    </AnchorProvider>
  );
}
