"use client";

import * as React from "react";

import { saveFeedback } from "@/features/feedback/server/actions";
import { NMButton } from "@/components/nm/button";
import { NMLabel, NMTextarea } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// 30/90-day feedback prompt (TASK-097) — a small dismissible card on the
// dashboard. Structured questions only; tone per Voice & Tone (no
// exclamation cheerfulness, concrete asks).

const TITLE: Record<"day30" | "day90", string> = {
  day30: "30 de zile cu NeuralMed — două întrebări",
  day90: "90 de zile cu NeuralMed — două întrebări",
};

export function FeedbackCard({ milestone }: { milestone: "day30" | "day90" }) {
  const [score, setScore] = React.useState<number | null>(null);
  const [keeps, setKeeps] = React.useState("");
  const [missing, setMissing] = React.useState("");
  const [referral, setReferral] = React.useState(false);
  const [state, setState] = React.useState<"open" | "saving" | "done" | "hidden">(
    "open",
  );

  if (state === "hidden") return null;
  if (state === "done") {
    return (
      <section className="border border-border-muted bg-card p-4">
        <p className="text-sm text-foreground">
          Mulțumim — răspunsurile au fost înregistrate.
        </p>
      </section>
    );
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (score === null || state === "saving") return;
    setState("saving");
    const result = await saveFeedback({
      milestone,
      score,
      answers: { keeps, missing, referral },
    });
    if (!result.ok) {
      notify.error(result.message);
      setState("open");
      return;
    }
    setState("done");
  }

  return (
    <section className="grid gap-4 border border-border-muted bg-card p-6">
      <div className="flex items-start justify-between gap-4">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          {TITLE[milestone]}
        </h2>
        <button
          type="button"
          onClick={() => setState("hidden")}
          className="text-faint hover:text-foreground"
          aria-label="Amână întrebările"
        >
          ×
        </button>
      </div>

      <form onSubmit={handleSubmit} className="grid gap-4">
        <fieldset className="grid gap-2">
          <legend className="text-sm text-foreground">
            Cât de probabil e să recomandați NeuralMed unui coleg? (1–5)
          </legend>
          <div className="flex gap-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setScore(n)}
                aria-pressed={score === n}
                className={`h-9 w-9 border text-sm ${
                  score === n
                    ? "border-primary bg-primary text-white"
                    : "border-border-muted hover:border-primary"
                }`}
              >
                {n}
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-1">
          <NMLabel htmlFor="fb-keeps">Ce funcționează cel mai bine?</NMLabel>
          <NMTextarea
            id="fb-keeps"
            rows={2}
            value={keeps}
            onChange={(e) => setKeeps(e.target.value)}
            maxLength={2000}
          />
        </div>
        <div className="grid gap-1">
          <NMLabel htmlFor="fb-missing">Ce lipsește sau încurcă?</NMLabel>
          <NMTextarea
            id="fb-missing"
            rows={2}
            value={missing}
            onChange={(e) => setMissing(e.target.value)}
            maxLength={2000}
          />
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={referral}
            onChange={(e) => setReferral(e.target.checked)}
          />
          Aș accepta o discuție de recomandare cu un coleg interesat.
        </label>

        <div>
          <NMButton type="submit" disabled={score === null || state === "saving"}>
            {state === "saving" ? "Se trimite…" : "Trimite"}
          </NMButton>
        </div>
      </form>
    </section>
  );
}
