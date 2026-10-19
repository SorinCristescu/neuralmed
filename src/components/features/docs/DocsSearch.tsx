"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileText, Hash, Search } from "lucide-react";

import { cn } from "@/lib/utils";

// Search over the docs the reader may see. The server filters by audience
// (src/app/api/docs/search/route.ts) — this box only queries and lists.

type Result = {
  id: string;
  url: string;
  type: "page" | "heading" | "text";
  content: string;
  breadcrumbs?: string[];
};

export function DocsSearch({
  basePath,
  onNavigate,
}: {
  basePath: string;
  onNavigate?: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<Result[] | null>(null);
  const [open, setOpen] = React.useState(false);
  const [highlight, setHighlight] = React.useState(0);
  const listId = React.useId();

  React.useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/docs/search?query=${encodeURIComponent(q)}&base=${encodeURIComponent(basePath)}`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        setResults((await res.json()) as Result[]);
        setHighlight(0);
      } catch {
        // aborted or offline: keep the previous list
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, basePath]);

  const go = (r: Result) => {
    setOpen(false);
    setQuery("");
    onNavigate?.();
    router.push(r.url);
  };

  // Under two characters there is nothing to search: no list, whatever an
  // earlier query returned.
  const active = query.trim().length >= 2 ? results : null;
  const shown = active?.slice(0, 12) ?? [];

  return (
    <div className="relative">
      <div className="flex h-9 items-center gap-2 border border-border-muted bg-background px-2.5 focus-within:border-primary">
        <Search aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!shown.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setHighlight((h) => (h + 1) % shown.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setHighlight((h) => (h - 1 + shown.length) % shown.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              go(shown[highlight]);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
          placeholder="Căutați în documentație…"
          aria-label="Căutați în documentație"
          role="combobox"
          aria-expanded={open && active !== null}
          aria-controls={listId}
          className="min-w-0 flex-1 bg-transparent font-mono text-xs outline-none placeholder:text-faint"
        />
      </div>
      {open && active !== null ? (
        <div
          id={listId}
          role="listbox"
          className="absolute inset-x-0 top-full z-30 mt-1 max-h-96 overflow-y-auto border border-border-muted bg-background"
        >
          {shown.length === 0 ? (
            <p className="px-3 py-3 text-xs text-muted-foreground">Niciun rezultat.</p>
          ) : (
            shown.map((r, i) => (
              <Link
                key={r.id}
                href={r.url}
                role="option"
                aria-selected={i === highlight}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.preventDefault();
                  go(r);
                }}
                onMouseEnter={() => setHighlight(i)}
                className={cn(
                  "flex items-start gap-2 border-b border-border-muted px-3 py-2 text-[13px] last:border-b-0",
                  i === highlight ? "bg-primary-soft text-primary" : "text-foreground",
                )}
              >
                {r.type === "page" ? (
                  <FileText aria-hidden className="mt-0.5 size-3.5 shrink-0" />
                ) : (
                  <Hash aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0">
                  <span className={cn("line-clamp-2", r.type === "page" && "font-medium")}>
                    {r.content}
                  </span>
                  {r.breadcrumbs?.length ? (
                    <span className="block truncate font-mono text-[11px] text-faint">
                      {r.breadcrumbs.join(" › ")}
                    </span>
                  ) : null}
                </span>
              </Link>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
