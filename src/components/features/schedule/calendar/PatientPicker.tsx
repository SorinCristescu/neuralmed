"use client";

import * as React from "react";
import { Search, UserPlus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { PatientCandidate } from "@/features/patients/server/matching";
import { searchPatientsForBooking } from "@/features/schedule/server/actions";
import { cn } from "@/lib/utils";

// Who the appointment is for (spec #1, D4). The booking starts with a search
// of the cabinet's patients; only when the person is not there does it become
// «Pacient nou» with Câmpurile minime. Matching itself happens on the server
// (Potrivirea pacientului): this only collects the choice.

export type NewPatientFields = {
  firstName: string;
  familyName: string;
  phone: string;
  email: string;
  cnp: string;
  dateOfBirth: string;
};

export type PatientChoice =
  | { kind: "none" }
  | { kind: "chosen"; patient: PatientCandidate }
  | { kind: "new"; fields: NewPatientFields };

export const EMPTY_NEW: NewPatientFields = {
  firstName: "",
  familyName: "",
  phone: "",
  email: "",
  cnp: "",
  dateOfBirth: "",
};

/** The new-patient form, started from what was typed in the search box. */
function fromSearch(q: string): NewPatientFields {
  const text = q.trim();
  if (/^[\d\s()+.\-/]+$/.test(text)) return { ...EMPTY_NEW, phone: text };
  const [firstName = "", ...rest] = text.split(/\s+/).filter(Boolean);
  return { ...EMPTY_NEW, firstName, familyName: rest.join(" ") };
}

export function describePatient(p: PatientCandidate): string {
  const parts = [p.phone ?? "fără telefon"];
  if (p.dateOfBirth) {
    const [y, m, d] = p.dateOfBirth.split("-");
    parts.push(`n. ${d}.${m}.${y}`);
  }
  return parts.join(" · ");
}

export function PatientPicker({
  value,
  onChange,
}: {
  value: PatientChoice;
  onChange: (next: PatientChoice) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<PatientCandidate[]>([]);
  const [searching, setSearching] = React.useState(false);

  // Debounced search; a newer query wins over a slower, older answer.
  React.useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      setSearching(true);
      void searchPatientsForBooking({ q })
        .then((res) => {
          if (live) setResults(res.ok ? res.patients : []);
        })
        .catch(() => live && setResults([]))
        .finally(() => live && setSearching(false));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);

  if (value.kind === "chosen") {
    return (
      <div className="flex items-center justify-between gap-3 border border-primary bg-primary-soft p-3">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium">{value.patient.fullName}</p>
          <p className="truncate font-mono text-xs text-muted-foreground">
            {describePatient(value.patient)}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => onChange({ kind: "none" })}
          aria-label={`Alegeți alt pacient în locul lui ${value.patient.fullName}`}
        >
          Schimbă
        </Button>
      </div>
    );
  }

  if (value.kind === "new") {
    const set = (key: keyof NewPatientFields) => (e: React.ChangeEvent<HTMLInputElement>) =>
      onChange({ kind: "new", fields: { ...value.fields, [key]: e.target.value } });
    return (
      <fieldset className="grid gap-3 border border-border p-3">
        <div className="flex items-center justify-between">
          <legend className="text-sm font-medium">Pacient nou</legend>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => onChange({ kind: "none" })}
            aria-label="Înapoi la căutare"
          >
            <X className="size-3.5" aria-hidden />
            Caută în cabinet
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field id="np-first" label="Prenume" value={value.fields.firstName} onChange={set("firstName")} autoFocus />
          <Field id="np-family" label="Nume" value={value.fields.familyName} onChange={set("familyName")} />
        </div>
        <Field
          id="np-phone"
          label="Telefon"
          value={value.fields.phone}
          onChange={set("phone")}
          placeholder="07xx xxx xxx"
          inputMode="tel"
        />
        <p className="border-t border-border-muted pt-3 text-xs text-muted-foreground">
          Opționale — se pot completa și mai târziu în fișă.
        </p>
        <Field id="np-email" label="Email" value={value.fields.email} onChange={set("email")} type="email" />
        <div className="grid grid-cols-2 gap-3">
          <Field id="np-cnp" label="CNP" value={value.fields.cnp} onChange={set("cnp")} inputMode="numeric" maxLength={13} />
          <Field id="np-dob" label="Data nașterii" value={value.fields.dateOfBirth} onChange={set("dateOfBirth")} type="date" />
        </div>
      </fieldset>
    );
  }

  const q = query.trim();
  const shown = q.length >= 2 ? results : [];
  return (
    <div className="grid gap-2">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          id="qb-patient-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Căutați după nume, telefon sau CNP"
          className="pl-9"
          autoComplete="off"
          aria-label="Caută pacientul"
          aria-controls="qb-patient-results"
          onKeyDown={(e) => {
            // Enter chooses the first match; it never submits the booking.
            if (e.key !== "Enter") return;
            e.preventDefault();
            if (shown[0]) onChange({ kind: "chosen", patient: shown[0] });
          }}
        />
      </div>
      {shown.length > 0 && (
        <ul id="qb-patient-results" className="max-h-48 divide-y divide-border overflow-y-auto border border-border">
          {shown.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => onChange({ kind: "chosen", patient: p })}
                className={cn(
                  "flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left",
                  "hover:bg-muted focus-visible:bg-muted focus-visible:outline-none",
                )}
              >
                <span className="text-sm font-medium">{p.fullName}</span>
                <span className="font-mono text-xs text-muted-foreground">{describePatient(p)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="text-xs text-muted-foreground empty:hidden">
        {q.length < 2
          ? ""
          : searching && shown.length === 0
            ? "Se caută…"
            : shown.length === 0
              ? `Niciun pacient „${q}” în cabinet. Adăugați-l ca pacient nou.`
              : ""}
      </p>
      <Button
        type="button"
        variant="outline"
        className="justify-self-start"
        onClick={() => onChange({ kind: "new", fields: fromSearch(q) })}
      >
        <UserPlus className="size-4" aria-hidden />
        Pacient nou
      </Button>
    </div>
  );
}

function Field({
  id,
  label,
  ...input
}: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Input id={id} autoComplete="off" {...input} />
    </div>
  );
}
