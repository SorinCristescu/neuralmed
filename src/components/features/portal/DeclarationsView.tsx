"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { TerminologyPicker } from "@/components/features/form-renderer/TerminologyPicker";
import { NMButton } from "@/components/nm/button";
import { NMField, NMInput, NMLabel } from "@/components/nm/input";
import {
  NMSelect,
  NMSelectContent,
  NMSelectItem,
  NMSelectTrigger,
  NMSelectValue,
} from "@/components/nm/select";
import {
  submitAllergy,
  submitMedication,
  submitSupplement,
} from "@/features/portal/server/declaration-actions";
import type { MyDeclarations } from "@/features/portal/server/my-record";
import type { PortalPractice } from "@/features/portal/server/practices";
import { notify } from "@/lib/toast";

// The patient's declarations (W10 UI, plan phase C).
//
// §10.2: "Declarations are made BY SELECTING FROM CONTROLLED LISTS (§4), never
// by typing free clinical text — except through the marked 'other, specify'
// escape hatch." The allergy field is therefore a TerminologyPicker, not a
// text box. Medication and supplements stay free text because the patient is
// reading a box at home, not choosing from a nomenclator.
//
// 🔴 EVERY DECLARATION IS SHOWN WITH ITS CONFIRMATION STATE. §10.3 requires an
// uploaded document to be "visibly marked as unreviewed"; the same honesty
// applies here. A patient who declared an allergy sees that their physician has
// not confirmed it yet — presenting it as settled record would misrepresent
// what the practice holds.
//
// ⚠️ ALLERGIES CARRY A DELIBERATE SECOND MESSAGE. §10.3's one exception is that
// a declared allergy reaches prescribing IMMEDIATELY, unconfirmed. The patient
// is told so, because a person deciding whether it is worth mentioning should
// know it takes effect at once.

type Kind = "allergy" | "medication" | "supplement";

const TABS: { value: Kind; label: string }[] = [
  { value: "allergy", label: "Alergii" },
  { value: "medication", label: "Medicație" },
  { value: "supplement", label: "Suplimente" },
];

export function DeclarationsView({
  practices,
  declarations,
}: {
  practices: PortalPractice[];
  declarations: MyDeclarations;
}) {
  const router = useRouter();
  const [kind, setKind] = React.useState<Kind>("allergy");
  // Preselected when there is only one — a patient with a single practice
  // should not have to answer a question with one possible answer.
  const [practiceId, setPracticeId] = React.useState(
    practices.length === 1 ? practices[0].id : "",
  );
  const [allergen, setAllergen] = React.useState<string[]>([]);
  const [reaction, setReaction] = React.useState("");
  const [name, setName] = React.useState("");
  const [dose, setDose] = React.useState("");
  const [pending, setPending] = React.useState(false);

  if (practices.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Nu sunteți încă înregistrat la niciun cabinet.
      </p>
    );
  }

  function reset() {
    setAllergen([]);
    setReaction("");
    setName("");
    setDose("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !practiceId) return;
    if (kind === "allergy" && !allergen[0]) {
      notify.error("Alegeți un alergen din listă.");
      return;
    }
    setPending(true);
    try {
      // One `await` per branch, each returning the same {ok} envelope, so the
      // narrowing below holds without a cast.
      const result =
        kind === "allergy"
          ? await submitAllergy({
              practiceId,
              selection: allergen[0],
              reaction: reaction || undefined,
            })
          : kind === "medication"
            ? await submitMedication({
                practiceId,
                name,
                dose: dose || undefined,
              })
            : await submitSupplement({
                practiceId,
                name,
                dose: dose || undefined,
              });

      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Declarația a fost trimisă medicului dumneavoastră.");
      reset();
      router.refresh();
    } finally {
      setPending(false);
    }
  }

  const list =
    kind === "allergy"
      ? declarations.allergies
      : kind === "medication"
        ? declarations.medication
        : declarations.supplements;

  return (
    <div className="grid gap-6">
      <nav
        aria-label="Tip declarație"
        className="flex flex-wrap gap-px border border-border-muted bg-border-muted"
      >
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            aria-pressed={kind === t.value}
            onClick={() => {
              setKind(t.value);
              reset();
            }}
            className={
              kind === t.value
                ? "flex-1 bg-primary px-4 py-3 font-mono text-xs uppercase tracking-[0.04em] text-primary-foreground"
                : "flex-1 bg-card px-4 py-3 font-mono text-xs uppercase tracking-[0.04em] transition-colors duration-150 ease-out hover:bg-surface-card"
            }
          >
            {t.label}
          </button>
        ))}
      </nav>

      <form onSubmit={handleSubmit} className="grid gap-4 border border-border-muted bg-card p-6">
        {practices.length > 1 && (
          <div className="grid gap-2">
            <NMLabel htmlFor="decl-practice">Cabinet</NMLabel>
            <NMSelect value={practiceId} onValueChange={setPracticeId}>
              <NMSelectTrigger id="decl-practice" aria-label="Cabinet">
                <NMSelectValue placeholder="Alegeți cabinetul" />
              </NMSelectTrigger>
              <NMSelectContent>
                {practices.map((p) => (
                  <NMSelectItem key={p.id} value={p.id}>
                    {p.name}
                  </NMSelectItem>
                ))}
              </NMSelectContent>
            </NMSelect>
          </div>
        )}

        {kind === "allergy" ? (
          <>
            <div className="grid gap-2">
              <NMLabel htmlFor="decl-allergen">Alergen</NMLabel>
              <TerminologyPicker
                id="decl-allergen"
                terminology="allergen"
                surface="patient"
                value={allergen}
                onChange={setAllergen}
                practiceId={practiceId || undefined}
              />
            </div>
            <NMField label="Ce reacție ați avut?" htmlFor="decl-reaction">
              <NMInput
                id="decl-reaction"
                value={reaction}
                onChange={(e) => setReaction(e.target.value)}
                placeholder="ex. erupție, dificultăți de respirație"
              />
            </NMField>
            {/* 🔴 §10.3's exception, said plainly to the person it affects. */}
            <p className="border-l-2 border-warning bg-warning/10 p-3 text-xs leading-relaxed">
              Alergiile declarate aici sunt afișate medicului imediat, la
              prescriere, chiar înainte de a fi confirmate.
            </p>
          </>
        ) : (
          <>
            <NMField
              label={kind === "medication" ? "Denumirea medicamentului" : "Denumirea suplimentului"}
              htmlFor="decl-name"
            >
              <NMInput
                id="decl-name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </NMField>
            <NMField label="Doza (opțional)" htmlFor="decl-dose">
              <NMInput
                id="decl-dose"
                value={dose}
                onChange={(e) => setDose(e.target.value)}
                placeholder="ex. 5 mg, 1 comprimat/zi"
              />
            </NMField>
          </>
        )}

        <div className="flex justify-end">
          <NMButton type="submit" disabled={pending || !practiceId}>
            {pending ? "Se trimite…" : "Trimite declarația"}
          </NMButton>
        </div>
      </form>

      <section className="grid gap-2">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Ce ați declarat până acum
        </h2>
        {list.length === 0 ? (
          <p className="text-sm text-faint">Nimic declarat încă.</p>
        ) : (
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {list.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-card p-4"
              >
                <span className="grid min-w-0 gap-0.5">
                  <span className="truncate font-mono text-sm">{d.label}</span>
                  {d.detail ? (
                    <span className="truncate font-mono text-xs text-faint">
                      {d.detail}
                    </span>
                  ) : null}
                </span>
                {/* Glyph + colour, never colour alone (docs/design.md). */}
                {d.confirmed ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-success">
                    <span aria-hidden>■</span> Confirmat de medic
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1.5 font-mono text-xs uppercase tracking-[0.04em] text-warning">
                    <span aria-hidden>▶</span> În așteptarea confirmării
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
