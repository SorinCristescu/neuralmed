"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import type { UpstreamUpdate } from "@/features/forms/server/upstream";
import {
  acknowledgeUpdate,
  mergeUpstream,
} from "@/features/forms/server/upstream-actions";
import { notify } from "@/lib/toast";

// Upstream library updates (W8 UI, plan phase D, spec §5.5).
//
// 🔴 THE DEFAULT IS "ASK", AND THE UI MUST LOOK LIKE IT. §5.5: "Everything else
// is the practice's choice. Never silently rewrite a practice's active
// template." So every row offers BOTH actions with equal weight, and the copy
// says what merging would do before it is done.
//
// The two automatic categories are shown differently — not as a nicer button,
// but as a statement that the change is already coming. A mandated consent
// update is not a choice the practice has, and presenting it as one would be
// the dishonest kind of politeness.

const REASON_COPY: Record<string, { label: string; body: string }> = {
  mandated_consent: {
    label: "Actualizare obligatorie",
    body:
      "Textul consimțământului s-a modificat prin lege. Actualizarea se aplică " +
      "automat și este consemnată în jurnalul de modificări.",
  },
  safety_type_correction: {
    label: "Corecție de siguranță",
    body:
      "Un câmp din nucleul formularului a primit o protecție suplimentară " +
      "(de ex. diagnostic din nomenclator). Se aplică automat.",
  },
};

export function UpstreamUpdates({ updates }: { updates: UpstreamUpdate[] }) {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);

  if (updates.length === 0) return null;

  async function handleMerge(u: UpstreamUpdate) {
    if (pending) return;
    setPending(u.practiceTemplateId);
    try {
      const result = await mergeUpstream({
        practiceTemplateId: u.practiceTemplateId,
      });
      if (!result.ok) {
        // The refusal a practice should read in full: an ordinary update is
        // theirs to choose, and the server will not merge it for them.
        notify.error(result.error.message);
        return;
      }
      notify.success("Formularul a fost actualizat din bibliotecă.");
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  async function handleStay(u: UpstreamUpdate) {
    if (pending) return;
    setPending(u.practiceTemplateId);
    try {
      const result = await acknowledgeUpdate({
        practiceTemplateId: u.practiceTemplateId,
        version: u.latestVersion,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Am reținut alegerea — păstrați versiunea proprie.");
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <section className="grid gap-2" data-doc="actualizari-biblioteca">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        Actualizări din biblioteca platformei
      </h2>
      <ul className="grid gap-px border border-border-muted bg-border-muted">
        {updates.map((u) => {
          const auto = u.autoMergeReason ? REASON_COPY[u.autoMergeReason] : null;
          const added = u.divergence?.added ?? [];
          return (
            <li key={u.practiceTemplateId} className="grid gap-3 bg-card p-4">
              <div className="grid gap-1">
                <span className="font-mono text-sm">{u.templateName}</span>
                <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
                  {/* Glyph + colour, never colour alone. */}
                  <span aria-hidden>{auto ? "▲" : "▶"}</span>{" "}
                  {auto ? auto.label : "Versiune nouă disponibilă"} · v
                  {u.latestVersion}
                </span>
              </div>

              {u.changeNote ? (
                <p className="border-l-2 border-border-muted pl-3 text-sm">
                  {u.changeNote}
                </p>
              ) : null}

              {auto ? (
                <p className="border-l-2 border-warning bg-warning/10 p-3 text-xs leading-relaxed">
                  {auto.body}
                </p>
              ) : null}

              {/* What the practice would be reconciling against. Keys, not a
                  JSON diff — a physician deciding whether to take an upstream
                  change needs to know what they added, not which keys moved. */}
              {added.length > 0 ? (
                <p className="text-xs text-faint">
                  Ați adăugat în acest formular: {added.join(", ")}. Câmpurile
                  proprii se păstrează la actualizare.
                </p>
              ) : null}

              <div className="flex flex-wrap justify-end gap-2">
                {/* Both actions, equal weight — the choice is real. */}
                {!auto && (
                  <NMButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleStay(u)}
                    disabled={pending !== null}
                    hint="Rămâneți pe versiunea cabinetului; această actualizare nu se mai propune"
                  >
                    Păstrez versiunea mea
                  </NMButton>
                )}
                <NMButton
                  type="button"
                  size="sm"
                  onClick={() => handleMerge(u)}
                  disabled={pending !== null}
                  hint="Formularul primește modificările platformei; câmpurile adăugate de dumneavoastră rămân"
                >
                  {pending === u.practiceTemplateId
                    ? "Se actualizează…"
                    : auto
                      ? "Aplică actualizarea"
                      : "Preiau actualizarea"}
                </NMButton>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
