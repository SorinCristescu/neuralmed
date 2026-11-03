"use client";

import * as React from "react";

import type { DemoMail } from "@/lib/demo/mailbox";
import { formatAppTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";

// The demo's simulated inbox (#95): the list, and the chosen e-mail as the
// patient sees it. The HTML renders in a sandboxed frame: no scripts, no
// navigation out of it.

const OUTCOME_NOTE: Record<DemoMail["outcome"], string> = {
  sent: "Trimis și la adresa reală.",
  skipped: "Adresă fictivă: a rămas doar aici.",
  failed: "Trimiterea reală nu a reușit; îl vedeți aici.",
};

export function DemoMailbox({ mails }: { mails: DemoMail[] }) {
  const [openId, setOpenId] = React.useState<string | null>(mails[0]?.id ?? null);
  const [asText, setAsText] = React.useState(false);
  const open = mails.find((m) => m.id === openId) ?? null;

  if (mails.length === 0) {
    return (
      <p className="max-w-5xl border border-border-muted bg-card p-6 text-sm text-muted-foreground" data-doc="casuta-goala">
        Niciun email încă. Mutați sau anulați o programare din calendar, trimiteți un formular unui pacient sau faceți o
        programare din portal: emailul apare aici.
      </p>
    );
  }

  return (
    <div className="grid max-w-5xl gap-px border border-border-muted bg-border-muted lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]" data-doc="casuta-email">
      <ul className="grid content-start gap-px bg-border-muted" aria-label="Emailuri">
        {mails.map((m) => (
          <li key={m.id}>
            <button
              type="button"
              onClick={() => setOpenId(m.id)}
              aria-current={m.id === openId ? "true" : undefined}
              className={cn(
                "grid w-full gap-0.5 bg-card px-4 py-3 text-left hover:bg-surface-card",
                m.id === openId && "bg-primary-soft hover:bg-primary-soft",
              )}
            >
              <span className="truncate text-sm font-medium">{m.subject}</span>
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {m.recipient} · {formatAppTime(m.createdAt, "d MMM, HH:mm")}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && (
        <section className="grid content-start gap-3 bg-card p-4" aria-label="Emailul deschis">
          <div className="grid gap-1">
            <h2 className="text-base font-semibold">{open.subject}</h2>
            <p className="font-mono text-[11px] text-muted-foreground">
              Către {open.recipient} · {formatAppTime(open.createdAt, "d MMMM yyyy, HH:mm")}
            </p>
            <p className="text-xs text-muted-foreground">{OUTCOME_NOTE[open.outcome]}</p>
          </div>
          {open.html && (
            <div className="flex gap-3 font-mono text-[11px] uppercase tracking-[0.04em]">
              <button type="button" onClick={() => setAsText(false)} className={cn(!asText ? "text-primary-strong" : "text-muted-foreground")}>
                Cum arată
              </button>
              <button type="button" onClick={() => setAsText(true)} className={cn(asText ? "text-primary-strong" : "text-muted-foreground")}>
                Text
              </button>
            </div>
          )}
          {open.html && !asText ? (
            <iframe
              title={open.subject}
              srcDoc={open.html}
              sandbox=""
              className="h-[640px] w-full border border-border-muted bg-white"
            />
          ) : (
            <pre className="whitespace-pre-wrap break-words border border-border-muted p-3 font-mono text-xs">{open.text}</pre>
          )}
        </section>
      )}
    </div>
  );
}
