"use client";

import * as React from "react";

import { NMField, NMInput } from "@/components/nm/input";
import { isMinorOn } from "@/features/patients/match";
import { GUARDIAN_RELATIONS, RELATION_LABEL, statedBirthDate, type GuardianRelation } from "@/features/patients/minor";
import { MINOR_NEEDS_GUARDIAN } from "@/features/patients/newPatientSchema";
import { NMSelect, NMSelectContent, NMSelectItem, NMSelectTrigger, NMSelectValue } from "@/components/nm/select";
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
  /** A minor's Aparținător (D10): their phone is the child's. */
  guardianName: string;
  guardianRelation: "" | GuardianRelation;
  guardianPhone: string;
};

export const EMPTY_NEW_PATIENT: NewPatientValues = {
  firstName: "",
  familyName: "",
  phone: "",
  noPhone: false,
  email: "",
  cnp: "",
  dateOfBirth: "",
  guardianName: "",
  guardianRelation: "",
  guardianPhone: "",
};

/** A minor by the CNP or the birth date typed. */
export function isMinorPatient(v: Pick<NewPatientValues, "cnp" | "dateOfBirth">): boolean {
  return isMinorOn(statedBirthDate({ cnp: v.cnp.trim(), dateOfBirth: v.dateOfBirth }));
}

/**
 * What the form still needs before it can be sent, said the way it is laid
 * out: a minor has no «Fără telefon», only an Aparținător. Null: complete.
 */
export function newPatientGap(v: NewPatientValues): string | null {
  if (!v.firstName.trim() || !v.familyName.trim()) return "Completați prenumele și numele pacientului.";
  if (isMinorPatient(v)) {
    return !v.guardianName.trim() || !v.guardianRelation || !v.guardianPhone.trim() ? MINOR_NEEDS_GUARDIAN : null;
  }
  return !v.noPhone && !v.phone.trim() ? "Completați telefonul pacientului sau bifați «Fără telefon»." : null;
}

/** What the server actions take, or null while Câmpurile minime are incomplete (newPatientGap says what). */
export function newPatientInput(v: NewPatientValues) {
  if (newPatientGap(v) !== null) return null;
  const minor = isMinorPatient(v);
  return {
    firstName: v.firstName.trim(),
    familyName: v.familyName.trim(),
    // A minor's phone is the Aparținător's.
    phone: minor ? v.guardianPhone.trim() : v.noPhone ? null : v.phone.trim(),
    noPhone: minor ? false : v.noPhone,
    guardian: minor
      ? { name: v.guardianName.trim(), relation: v.guardianRelation as GuardianRelation, phone: v.guardianPhone.trim() }
      : null,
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
  const set = (key: Exclude<keyof NewPatientValues, "noPhone" | "guardianRelation">) => (e: React.ChangeEvent<HTMLInputElement>) => {
    const next = { ...value, [key]: e.target.value };
    // The CNP fills the birth date (D5) while that date is still the CNP's
    // own — empty, or what the previous CNP gave — so correcting a CNP
    // corrects the date, and a date typed by hand stays.
    if (key === "cnp") {
      const before = cnpFacts(value.cnp.trim())?.dateOfBirth ?? "";
      const facts = cnpFacts(e.target.value.trim());
      if (!value.dateOfBirth || value.dateOfBirth === before) next.dateOfBirth = facts?.dateOfBirth ?? "";
    }
    onChange(next);
  };
  const sex = cnpFacts(value.cnp.trim())?.sex;
  const minor = isMinorPatient(value);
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
      {minor ? (
        // A minor (D10): the Aparținător is asked for, and their phone is the child's.
        <fieldset className="grid gap-3 border border-border p-3" data-doc="apartinator">
          <legend className="px-1 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Aparținător — pacientul este minor
          </legend>
          <Field id={id("guardian-name")} label="Numele aparținătorului" value={value.guardianName} onChange={set("guardianName")} />
          <div className="grid grid-cols-2 gap-3">
            <NMField label="Relația" htmlFor={id("guardian-relation")}>
              <NMSelect
                value={value.guardianRelation || undefined}
                onValueChange={(v) => onChange({ ...value, guardianRelation: v as GuardianRelation })}
              >
                <NMSelectTrigger id={id("guardian-relation")} aria-label="Relația">
                  <NMSelectValue placeholder="Alegeți…" />
                </NMSelectTrigger>
                <NMSelectContent>
                  {GUARDIAN_RELATIONS.map((r) => (
                    <NMSelectItem key={r} value={r}>
                      {RELATION_LABEL[r]}
                    </NMSelectItem>
                  ))}
                </NMSelectContent>
              </NMSelect>
            </NMField>
            <Field
              id={id("guardian-phone")}
              label="Telefonul aparținătorului"
              value={value.guardianPhone}
              onChange={set("guardianPhone")}
              placeholder="07xx xxx xxx"
              inputMode="tel"
            />
          </div>
          <p className="text-xs text-muted-foreground">
            Mesajele despre copil (programări, mementouri, formulare) merg pe acest telefon.
          </p>
        </fieldset>
      ) : (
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
      )}
      <p className="border-t border-border-muted pt-3 text-xs text-muted-foreground">
        Opționale — se pot completa și mai târziu în fișă.
      </p>
      <Field id={id("email")} label="Email" value={value.email} onChange={set("email")} type="email" />
      <div className="grid grid-cols-2 gap-3">
        <Field
          id={id("cnp")}
          label="CNP"
          value={value.cnp}
          onChange={set("cnp")}
          inputMode="numeric"
          maxLength={13}
          hint={sex ? `Sex din CNP: ${sex === "F" ? "feminin" : "masculin"}` : undefined}
        />
        <Field id={id("dob")} label="Data nașterii" value={value.dateOfBirth} onChange={set("dateOfBirth")} type="date" />
      </div>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  ...input
}: { id: string; label: string; hint?: string } & React.ComponentProps<typeof NMInput>) {
  return (
    <NMField label={label} htmlFor={id} hint={hint}>
      <NMInput id={id} autoComplete="off" {...input} />
    </NMField>
  );
}
