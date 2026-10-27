"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { NMButton } from "@/components/nm/button";
import { NMField, NMInput } from "@/components/nm/input";
import type { PatientProfile } from "@/features/portal/patient-profile";
import { saveMyProfile } from "@/features/portal/server/profile-actions";

// «Profilul meu» (ticket #85): filled in once on an account made directly
// on neuralmed.io. The cabinet that links the account receives it as a
// Propunere de modificare; it never changes a Fișă by itself.

type Values = { [K in keyof PatientProfile]: string };

const EMPTY: Values = {
  firstName: "",
  familyName: "",
  dateOfBirth: "",
  phone: "",
  addressLine: "",
  addressCity: "",
  addressCounty: "",
};

export function ProfileForm({ profile, submitLabel }: { profile: PatientProfile | null; submitLabel: string }) {
  const router = useRouter();
  const [values, setValues] = React.useState<Values>(profile ? { ...EMPTY, ...profile } : EMPTY);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);
  const [pending, start] = React.useTransition();

  const field = (key: keyof Values) => ({
    id: `profil-${key}`,
    value: values[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setSaved(false);
      setValues({ ...values, [key]: e.target.value });
    },
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    start(async () => {
      setError(null);
      const result = await saveMyProfile(values);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setSaved(true);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="grid gap-3" data-doc="profil-pacient">
      <div className="grid grid-cols-2 gap-3">
        <NMField label="Prenume" htmlFor="profil-firstName">
          <NMInput {...field("firstName")} autoComplete="given-name" />
        </NMField>
        <NMField label="Nume" htmlFor="profil-familyName">
          <NMInput {...field("familyName")} autoComplete="family-name" />
        </NMField>
      </div>
      {/* A date input keeps its own width on a phone: one per row there. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <NMField label="Data nașterii" htmlFor="profil-dateOfBirth">
          <NMInput {...field("dateOfBirth")} type="date" autoComplete="bday" />
        </NMField>
        <NMField label="Telefon" htmlFor="profil-phone">
          <NMInput {...field("phone")} inputMode="tel" autoComplete="tel" placeholder="07xx xxx xxx" />
        </NMField>
      </div>
      <NMField label="Adresa (opțional)" htmlFor="profil-addressLine">
        <NMInput {...field("addressLine")} autoComplete="street-address" />
      </NMField>
      <div className="grid grid-cols-2 gap-3">
        <NMField label="Localitatea" htmlFor="profil-addressCity">
          <NMInput {...field("addressCity")} autoComplete="address-level2" />
        </NMField>
        <NMField label="Județul" htmlFor="profil-addressCounty">
          <NMInput {...field("addressCounty")} autoComplete="address-level1" />
        </NMField>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger-strong">
          {error}
        </p>
      )}
      {saved && !error && (
        <p role="status" className="text-sm text-muted-foreground">
          Profilul a fost salvat.
        </p>
      )}
      <NMButton type="submit" disabled={pending}>
        {pending ? "Se salvează…" : submitLabel}
      </NMButton>
    </form>
  );
}
