"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import type {
  PendingProposal,
  UnconfirmedDeclaration,
} from "@/features/patients/server/declarations-review";
import {
  confirmDeclaration,
  reviewProposal,
} from "@/features/patients/server/review-actions";
import { notify } from "@/lib/toast";

// Staff review of patient declarations (W10 UI, plan phase C2).
//
// 🔴 WHY THIS SURFACE HAS TO EXIST. The portal lets a patient declare an
// allergy that reaches prescribing IMMEDIATELY, unconfirmed (§10.3's one
// deliberate exception). Without a place to confirm or dismiss it, that
// exception becomes permanent: every declaration stays forever "the patient
// said so", and the physician's banner fills with unresolved claims until it
// is ignored — which defeats the safety signal it exists to carry.

const KIND_LABEL: Record<string, string> = {
  allergy: "Alergie",
  medication: "Medicație",
  history: "Antecedent",
};

const TARGET_LABEL: Record<string, string> = {
  allergy: "Alergie",
  medication: "Medicație",
  history: "Antecedente",
  demographics: "Date personale",
  supplement: "Supliment",
};

// Where a proposal came from, said next to its kind.
const SOURCE_NOTE: Record<string, string> = {
  intake: " · din fișa de preconsultație",
  reception_ai: " · de la Recepția AI, numărul de pe care a sunat",
};

const CATEGORY_LABEL: Record<string, string> = {
  family: "Antecedente heredo-colaterale",
  personal_pathological: "Antecedente personale patologice",
  personal_physiological: "Antecedente personale fiziologice",
  surgical: "Intervenții chirurgicale",
  risk_factor: "Factori de risc",
  immunisation: "Imunizări",
};

// Proposal payload keys → the wording the Fișa medicală uses. Unknown keys
// still render (label = key) so nothing a patient sent is hidden.
const FIELD_LABEL: Record<string, string> = {
  sex: "Sex",
  citizenship: "Cetățenie",
  idDocType: "Tip act de identitate",
  idDocNumber: "Serie și număr act",
  address: "Adresă",
  addressLine: "Adresă",
  addressCity: "Localitate",
  addressCounty: "Județ",
  validFrom: "Asigurat de la",
  validTo: "Asigurat până la",
  familyDoctor: "Medic de familie",
  insured: "Asigurat",
  houseCode: "Casa de asigurări",
  category: "Categorie de asigurat",
  exemptionBasis: "Scutire de coplată",
};
const VALUE_LABEL: Record<string, string> = {
  M: "Masculin",
  F: "Feminin",
  unspecified: "Nespecificat",
  CI: "CI",
  passport: "Pașaport",
  other: "Alt act",
  da: "Da",
  nu: "Nu",
};

function payloadRows(payload: Record<string, unknown>): [string, string][] {
  const rows: [string, string][] = [];
  const add = (k: string, v: unknown) => {
    if (v === null || v === undefined || v === "") return;
    const text = typeof v === "string" ? (VALUE_LABEL[v] ?? v) : JSON.stringify(v);
    rows.push([FIELD_LABEL[k] ?? k, text]);
  };
  for (const [k, v] of Object.entries(payload)) {
    if (k === "source") continue;
    if (k === "insurance" && v && typeof v === "object") {
      for (const [ik, iv] of Object.entries(v as Record<string, unknown>)) add(ik, iv);
    } else add(k, v);
  }
  return rows;
}

/** Datele de identitate: what the record holds now next to what accepting writes (D12). */
function DiffTable({ rows }: { rows: NonNullable<PendingProposal["diff"]> }) {
  if (rows.length === 0) {
    return <p className="text-sm text-muted-foreground">Nimic nu se schimbă față de fișă.</p>;
  }
  return (
    <table className="w-full text-left text-sm">
      <thead>
        <tr className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          <th scope="col" className="py-1 pr-4 font-medium">Câmp</th>
          <th scope="col" className="py-1 pr-4 font-medium">În fișă acum</th>
          <th scope="col" className="py-1 font-medium">Propus</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.label} className="border-t border-border-muted align-top">
            <th scope="row" className="py-1.5 pr-4 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              {r.label}
            </th>
            <td className="py-1.5 pr-4 break-words text-muted-foreground">
              {r.before ?? <span className="text-faint">—</span>}
            </td>
            <td className="py-1.5 break-words font-medium text-foreground">{r.after}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function DeclarationReview({
  proposals,
  declarations,
}: {
  proposals: PendingProposal[];
  declarations: UnconfirmedDeclaration[];
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState<Record<string, string>>({});

  if (proposals.length === 0 && declarations.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Nimic de revizuit din partea pacientului.
      </p>
    );
  }

  async function handleConfirm(d: UnconfirmedDeclaration) {
    if (pending) return;
    setPending(d.id);
    try {
      const result = await confirmDeclaration({ id: d.id, kind: d.kind });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Declarația a fost confirmată.");
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  async function handleProposal(
    p: PendingProposal,
    decision: "accepted" | "rejected",
  ) {
    if (pending) return;
    const note = notes[p.id]?.trim() ?? "";
    // 🔴 Enforced here, in the action, and by the 0070 CHECK. A rejection with
    // no reason is indistinguishable from being ignored.
    if (decision === "rejected" && note === "") {
      notify.error("Motivați respingerea — pacientul primește răspunsul.");
      return;
    }
    setPending(p.id);
    try {
      const result = await reviewProposal({
        proposalId: p.id,
        decision,
        note: note || undefined,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success(
        decision === "rejected"
          ? "Propunerea a fost respinsă."
          : "applied" in result && result.applied
            ? "Datele au fost trecute în fișă."
            : "Propunerea a fost acceptată. Modificarea se face în fișă.",
      );
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <div className="grid gap-6">
      {declarations.length > 0 && (
        <section className="grid gap-2">
          <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Declarate de pacient, neconfirmate
          </h3>
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {declarations.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 bg-card p-4"
              >
                <span className="grid min-w-0 gap-0.5">
                  <span className="truncate font-mono text-sm">
                    {d.label}
                  </span>
                  <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
                    {/* Glyph + colour, never colour alone. */}
                    <span aria-hidden>▶</span> {KIND_LABEL[d.kind] ?? d.kind}
                    {d.detail
                      ? ` · ${d.kind === "history" ? (CATEGORY_LABEL[d.detail] ?? d.detail) : d.detail}`
                      : ""}
                  </span>
                </span>
                <NMButton
                  type="button"
                  size="sm"
                  onClick={() => handleConfirm(d)}
                  disabled={pending !== null}
                >
                  {pending === d.id ? "Se confirmă…" : "Confirmă"}
                </NMButton>
              </li>
            ))}
          </ul>
        </section>
      )}

      {proposals.length > 0 && (
        <section className="grid gap-2">
          <h3 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Propuneri de modificare
          </h3>
          <ul className="grid gap-px border border-border-muted bg-border-muted">
            {proposals.map((p) => (
              <li key={p.id} className="grid gap-3 bg-card p-4">
                <span className="grid gap-0.5">
                  <span className="font-mono text-xs uppercase tracking-[0.04em] text-faint">
                    {TARGET_LABEL[p.target] ?? p.target}
                    {SOURCE_NOTE[String(p.payload.source)] ?? ""}
                  </span>
                  {p.diff ? (
                    <DiffTable rows={p.diff} />
                  ) : (
                    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                      {payloadRows(p.payload).map(([k, v]) => (
                        <React.Fragment key={k}>
                          <dt className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
                            {k}
                          </dt>
                          <dd className="break-words text-foreground">{v}</dd>
                        </React.Fragment>
                      ))}
                    </dl>
                  )}
                </span>
                {p.problems.length > 0 && (
                  <p role="status" className="border border-warning bg-warning-soft p-3 text-sm">
                    Nu se poate accepta așa: {p.problems.join(" ")} Respingeți propunerea cu motivul de mai sus.
                  </p>
                )}
                {/* Accepting applies the values after the record's own checks
                    (proposal-apply.ts); a value that fails refuses the whole
                    proposal. Insurance becomes a new history row. */}
                <p className="text-xs text-faint">
                  „Acceptă” trece datele în fișă, după aceleași verificări ca la editare. Asigurarea se
                  adaugă ca rând nou în istoric.
                </p>
                <NMInput
                  aria-label="Motivul deciziei"
                  placeholder="Motiv (obligatoriu la respingere)"
                  value={notes[p.id] ?? ""}
                  onChange={(e) =>
                    setNotes((n) => ({ ...n, [p.id]: e.target.value }))
                  }
                />
                <div className="flex justify-end gap-2">
                  <NMButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleProposal(p, "rejected")}
                    disabled={pending !== null}
                  >
                    Respinge
                  </NMButton>
                  <NMButton
                    type="button"
                    size="sm"
                    onClick={() => handleProposal(p, "accepted")}
                    disabled={pending !== null || p.problems.length > 0}
                  >
                    Acceptă
                  </NMButton>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
