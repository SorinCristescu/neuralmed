import * as React from "react";
import Link from "next/link";
import type { MDXComponents } from "mdx/types";
import { AlertTriangle, Info, OctagonAlert, SlidersHorizontal } from "lucide-react";

import { DOCS_IS_DEMO } from "@/lib/docs/deployment";
import { cn } from "@/lib/utils";

import { Ecran, Marcaj, Sageata, Zona } from "./Ecran";
import { Intrebare, Intrebari } from "./Intrebari";
import { Tab, Taburi } from "./Taburi";
import { Hint } from "@/components/ui/hint";

// The vocabulary Documentație pages are written in (docs/plans/documentatie.md
// §6). Everything is drawn with the NeuralMed DS — Inter headings, Geist Mono
// labels, flat, no radius, borders over shadows — so the docs read as part of
// the app. Component names are Romanian because the authors write Romanian.

// `ecran` / `tab` on Pasi and `tinta` on Pas make the steps a guided tour
// for the assistant (src/lib/docs/walkthrough.ts); the page itself draws the
// steps the same either way.
function Pasi({ children }: { children: React.ReactNode; ecran?: string; tab?: string }) {
  return <ol className="nm-docs-steps not-prose my-6 grid gap-6">{children}</ol>;
}

function Pas({ titlu, children }: { titlu: string; tinta?: string; children?: React.ReactNode }) {
  return (
    <li className="nm-docs-step relative grid gap-2 pl-11">
      <p className="font-sans text-base font-semibold leading-7 text-foreground">{titlu}</p>
      {children ? <div className="nm-docs-prose text-sm">{children}</div> : null}
    </li>
  );
}

const NOTA = {
  info: { icon: Info, label: "Bine de știut", box: "border-primary bg-primary-soft", ink: "text-primary" },
  atentie: {
    icon: AlertTriangle,
    label: "Atenție",
    box: "border-warning bg-warning-soft",
    ink: "text-warning",
  },
  important: {
    icon: OctagonAlert,
    label: "Important",
    box: "border-danger-strong bg-danger-soft",
    ink: "text-danger-strong",
  },
} as const;

function Nota({
  tip = "info",
  titlu,
  children,
}: {
  tip?: keyof typeof NOTA;
  titlu?: string;
  children: React.ReactNode;
}) {
  const n = NOTA[tip];
  return (
    <aside className={cn("not-prose my-6 grid gap-1 border-l-4 px-4 py-3", n.box)}>
      <p
        className={cn(
          "flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.04em]",
          n.ink,
        )}
      >
        <n.icon aria-hidden className="size-3.5" />
        {titlu ?? n.label}
      </p>
      <div className="nm-docs-prose text-sm text-foreground">{children}</div>
    </aside>
  );
}

// The on-screen label of something to click, drawn like the app's buttons so
// the reader recognises it.
function Buton({ children, secundar }: { children: React.ReactNode; secundar?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center whitespace-nowrap border px-1.5 py-px align-baseline font-mono text-[11px] font-medium uppercase tracking-[0.04em]",
        secundar
          ? "border-border bg-background text-foreground"
          : "border-primary bg-primary text-white",
      )}
    >
      {children}
    </span>
  );
}

// A navigation path: "Organizație › Membri".
function Meniu({ children }: { children: string }) {
  const parts = String(children).split("›").map((s) => s.trim());
  return (
    <span className="inline-flex flex-wrap items-baseline gap-1 font-mono text-[12px] font-medium uppercase tracking-[0.04em] text-foreground">
      {parts.map((p, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <span className="text-faint">›</span> : null}
          <span className="border-b border-primary">{p}</span>
        </React.Fragment>
      ))}
    </span>
  );
}

function Rol({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center border border-border-muted bg-surface-card px-1.5 py-px align-baseline font-mono text-[11px] uppercase tracking-[0.04em] text-foreground">
      {children}
    </span>
  );
}

function Carduri({ children }: { children: React.ReactNode }) {
  return <div className="not-prose my-6 grid gap-px border border-border-muted bg-border-muted sm:grid-cols-2">{children}</div>;
}

function Card({
  titlu,
  href,
  children,
}: {
  titlu: string;
  href: string;
  children?: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      className="group grid gap-1 bg-background p-4 transition-colors duration-150 hover:bg-primary-soft"
    >
      <span className="font-sans text-base font-semibold text-foreground group-hover:text-primary">
        {titlu} →
      </span>
      {children ? <span className="text-sm text-muted-foreground">{children}</span> : null}
    </Link>
  );
}

function Heading({
  as: Tag,
  className,
  ...props
}: React.ComponentProps<"h2"> & { as: "h2" | "h3" | "h4" }) {
  return (
    <Tag className={cn("group scroll-mt-6", className)} {...props}>
      {props.children}
      {props.id ? (
        <Hint text="Link direct la această secțiune; îl puteți copia și trimite">
          <a
            href={`#${props.id}`}
            aria-label="Link către această secțiune"
            className="ml-2 text-faint no-underline opacity-0 transition-opacity group-hover:opacity-100"
          >
            #
          </a>
        </Hint>
      ) : null}
    </Tag>
  );
}

function Anchor({ href = "", ...props }: React.ComponentProps<"a">) {
  if (href.startsWith("/") || href.startsWith("#")) {
    return <Link href={href} {...props} />;
  }
  // Links in the prose describe their own destination; an external one is the
  // exception worth a hint, since it leaves the app in a new tab.
  return (
    <Hint text="Se deschide într-un tab nou, în afara aplicației">
      <a href={href} target="_blank" rel="noreferrer" {...props} />
    </Hint>
  );
}

// "În demo: …" — how the page's feature behaves in the demo cabinet
// (docs/plans/documentatie-demo.md). Renders nothing in the main app.
function InDemo({ children }: { children: React.ReactNode }) {
  if (!DOCS_IS_DEMO) return null;
  return (
    <aside className="not-prose my-6 grid gap-1 border-l-4 border-primary bg-primary-soft px-4 py-3">
      <p className="flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.04em] text-primary">
        <SlidersHorizontal aria-hidden className="size-3.5" />
        În demo
      </p>
      <div className="nm-docs-prose text-sm text-foreground">{children}</div>
    </aside>
  );
}

// `canSee` answers whether the reader may open a docs URL — cards to sections
// hidden from their role are not drawn (a card must never lead to "not
// found").
export function docsMdxComponents(canSee: (href: string) => boolean = () => true): MDXComponents {
  return {
    h2: (p) => <Heading as="h2" {...p} />,
    h3: (p) => <Heading as="h3" {...p} />,
    h4: (p) => <Heading as="h4" {...p} />,
    a: ({ href, ...p }) => <Anchor href={href} {...p} />,
    table: (p) => (
      <div className="my-6 overflow-x-auto">
        <table {...p} />
      </div>
    ),
    Pasi,
    Pas,
    Nota,
    InDemo,
    Buton,
    Meniu,
    Rol,
    Carduri,
    Card: (p: React.ComponentProps<typeof Card>) =>
      canSee(p.href) ? <Card {...p} /> : null,
    Taburi,
    Tab,
    Intrebari,
    Intrebare,
    Ecran,
    Sageata,
    Marcaj,
    Zona,
  };
}
