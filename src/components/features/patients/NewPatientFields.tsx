"use client";

import * as React from "react";

import { Input } from "@/components/ui/input";
import { cnpFacts } from "@/lib/cnp";

// The one «Pacient nou» form (spec #1, D5): Câmpurile minime — first name,
// family name, phone — then what can wait (email, CNP, birth date). The
// booking dialog, the Pacienți list and «Pacient sosit» all use it, so a
// patient is the same record whichever door they came in by.

export type NewPatientValues = {
  firstName: string;
  familyName: string;
  phone: string;
  /** «Fără telefon» (D9): only a person ticks it; the patient gets no messages. */
  noPhone: boolean;
  email: string;
  cnp: string;
  dateOfBirth: string;
};

export const EMPTY_NEW_PATIENT: NewPatientValues = {
  firstName: "",
  familyName: "",
  phone: "",
  noPhone: false,
  email: "",
  cnp: "",
  dateOfBirth: "",
};

/** What the server actions take, or null while Câmpurile minime are incomplete. */
export function newPatientInput(v: NewPatientValues) {
  if (!v.firstName.trim() || !v.familyName.trim()) return null;
  if (!v.noPhone && !v.phone.trim()) return null;
  return {
    firstName: v.firstName.trim(),
    familyName: v.familyName.trim(),
    phone: v.noPhone ? null : v.phone.trim(),
    noPhone: v.noPhone,
    email: v.email.trim() || null,
    cnp: v.cnp.trim() || null,
    dateOfBirth: v.dateOfBirth || null,
  };
}

export function NewPatientFields({
  value,
  onChange,
  idPrefix = "np",
}: {
  value: NewPatientValues;
  onChange: (next: NewPatientValues) => void;
  /** Keeps ids unique when two forms could share a page. */
  idPrefix?: string;
}) {
  const set = (key: Exclude<keyof NewPatientValues, "noPhone">) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = { ...value, [key]: e.target.value };
    // A valid CNP fills the birth date when it is still empty (D5).
    if (key === "cnp" && !value.dateOfBirth) {
      const facts = cnpFacts(e.target.value.trim());
      if (facts) next.dateOfBirth = facts.dateOfBirth;
    }
    onChange(next);
  };
  const id = (name: string) => `${idPrefix}-${name}`;

  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-3">
        <Field
          id={id("first")}
          label="Prenume"
          value={value.firstName}
          onChange={set("firstName")}
          autoFocus
          data-doc="camp-prenume"
        />
        <Field id={id("family")} label="Nume" value={value.familyName} onChange={set("familyName")} />
      </div>
      <div className="grid gap-2">
        <Field
          id={id("phone")}
          label="Telefon"
          value={value.noPhone ? "" : value.phone}
          onChange={set("phone")}
          placeholder="07xx xxx xxx"
          inputMode="tel"
          disabled={value.noPhone}
        />
        <label className="flex items-center gap-2 text-xs text-muted-foreground">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={value.noPhone}
            onChange={(e) => onChange({ ...value, noPhone: e.target.checked })}
          />
          Fără telefon — pacientul nu va primi mesaje
        </label>
      </div>
      <p className="border-t border-border-muted pt-3 text-xs text-muted-foreground">
        Opționale — se pot completa și mai târziu în fișă.
      </p>
      <Field id={id("email")} label="Email" value={value.email} onChange={set("email")} type="email" />
      <div className="grid grid-cols-2 gap-3">
        <Field id={id("cnp")} label="CNP" value={value.cnp} onChange={set("cnp")} inputMode="numeric" maxLength={13} />
        <Field id={id("dob")} label="Data nașterii" value={value.dateOfBirth} onChange={set("dateOfBirth")} type="date" />
      </div>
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
