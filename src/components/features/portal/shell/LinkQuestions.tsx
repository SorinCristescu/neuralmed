"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import type { LinkQuestion } from "@/features/portal/server/link-answers";
import { submitLinkAnswers } from "@/features/portal/server/link-actions";
import { cn } from "@/lib/utils";

// „Cine sunt acești pacienți?” (ticket #83): several people are registered on
// the account's email. For each, the account says „Eu”, „În grija mea” or
// „Nu-l cunosc”; the last leaves Recepția a task to correct the email.

type Answer = "self" | "care" | "unknown";
const OPTIONS: { value: Answer; label: string }[] = [
  { value: "self", label: "Eu" },
  { value: "care", label: "În grija mea" },
  { value: "unknown", label: "Nu-l cunosc" },
];

export function LinkQuestions({ questions }: { questions: LinkQuestion[] }) {
  const router = useRouter();
  const [answers, setAnswers] = React.useState<Record<string, Answer>>({});
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();
  const complete = questions.every((q) => answers[q.key]);

  const submit = () =>
    start(async () => {
      setError(null);
      const result = await submitLinkAnswers({ answers: questions.map((q) => ({ key: q.key, answer: answers[q.key] })) });
      if (!result.ok) setError(result.error);
      else router.refresh();
    });

  return (
    <section aria-labelledby="link-questions" className="grid gap-4 rounded-[var(--r-card)] border border-primary bg-card p-4 lg:p-6">
      <div className="grid gap-1">
        <h2 id="link-questions" className="font-sans text-lg font-semibold tracking-tight">
          Cine sunt acești pacienți?
        </h2>
        <p className="text-sm text-muted-foreground">
          Pe adresa dumneavoastră de email sunt înregistrate mai multe persoane. Spuneți-ne cine este fiecare.
        </p>
      </div>
      <div className="grid gap-3">
        {questions.map((q) => (
          <fieldset key={q.key} className="grid gap-2 rounded-[var(--r-ctl)] border border-border-muted p-3">
            <legend className="sr-only">{q.fullName}</legend>
            <span className="grid gap-0.5">
              <span className="font-medium">{q.fullName}</span>
              <span className="font-mono text-[11px] text-muted-foreground">{q.cabinets.join(" · ")}</span>
            </span>
            <div role="radiogroup" aria-label={q.fullName} className="grid grid-cols-3 rounded-[var(--r-seg)] bg-surface-deep/70 p-0.5 lg:border lg:border-border lg:bg-surface-card">
              {OPTIONS.map((o) => {
                const on = answers[q.key] === o.value;
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    onClick={() => setAnswers({ ...answers, [q.key]: o.value })}
                    className={cn(
                      "min-h-10 px-1 font-mono text-xs transition-colors duration-150",
                      on
                        ? "rounded-[calc(var(--r-seg)-2px)] bg-card text-foreground shadow-[0_1px_3px_rgba(0,0,0,0.12)] lg:rounded-none lg:bg-ink lg:text-white lg:shadow-none"
                        : "text-muted-foreground lg:text-foreground",
                    )}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
            {answers[q.key] === "unknown" && (
              <p className="text-xs text-muted-foreground">Nu-l vedeți în cont. Anunțăm cabinetul să corecteze emailul din fișa lui.</p>
            )}
          </fieldset>
        ))}
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger-strong">
          {error}
        </p>
      )}
      <NMButton type="button" disabled={!complete || pending} onClick={submit}>
        {pending ? "Se salvează…" : "Gata"}
      </NMButton>
    </section>
  );
}
