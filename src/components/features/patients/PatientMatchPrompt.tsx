"use client";

import { NMButton } from "@/components/nm/button";
import type { PatientCandidate } from "@/features/patients/server/identity";
import { describePatient } from "./describePatient";

// «E aceeași persoană?» (spec #1, D2/D4): the server found patients this new
// one might be. The person picks one of them, or confirms a new patient. The
// booking dialog and «Pacient nou» show the same question.

export function PatientMatchPrompt({
  message,
  candidates,
  chooseLabel,
  onChoose,
  onNew,
  pending = false,
}: {
  /** From the server: why it asks ("Pe acest număr există deja:"). */
  message: string;
  candidates: PatientCandidate[];
  /** What choosing an existing patient does here ("Da, e aceeași persoană"). */
  chooseLabel: string;
  onChoose: (patient: PatientCandidate) => void;
  onNew: () => void;
  pending?: boolean;
}) {
  return (
    <div role="alert" className="grid gap-3 border border-warning bg-warning-soft p-3">
      <div className="grid gap-1">
        <p className="text-sm font-medium">E aceeași persoană?</p>
        <p className="text-sm text-muted-foreground">{message}</p>
      </div>
      <ul className="grid gap-2">
        {candidates.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-3">
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{c.fullName}</span>
              <span className="block truncate font-mono text-xs text-muted-foreground">{describePatient(c)}</span>
            </span>
            <NMButton
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              hint="Se folosește fișa existentă; nu se creează un pacient nou"
              onClick={() => onChoose(c)}
            >
              {chooseLabel}
            </NMButton>
          </li>
        ))}
      </ul>
      <NMButton
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending}
        className="justify-self-start"
        hint="Se creează o fișă nouă, separată de cele găsite"
        onClick={onNew}
      >
        Nu, pacient nou
      </NMButton>
    </div>
  );
}
