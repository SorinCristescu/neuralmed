"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus, Search } from "lucide-react";

import {
  createPatient,
  type PatientRow,
} from "@/features/patients/server/actions";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMField, NMInput } from "@/components/nm/input";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";

// Patients list (TASK-032, PRD § UI/UX — Patients). Server-rendered rows;
// search round-trips through the URL (?q=) so the RSC page re-queries under
// RLS. Creation navigates straight into the new record where the consent
// flow lives.

function NewPatientDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [fullName, setFullName] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [cnp, setCnp] = React.useState("");
  const [dateOfBirth, setDateOfBirth] = React.useState("");

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const result = await createPatient({
        fullName,
        phone,
        email,
        cnp,
        dateOfBirth,
      });
      if (!result.ok) {
        notify.error(result.error.message);
        return;
      }
      notify.success("Pacientul a fost înregistrat.");
      setOpen(false);
      router.push(`/patients/${result.data.id}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={setOpen}>
      <NMDialogTrigger asChild>
        <NMButton className="shrink-0 whitespace-nowrap">
          <Plus aria-hidden /> Pacient nou
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Pacient nou</NMDialogTitle>
          <NMDialogDescription>
            Datele de contact pot fi completate și mai târziu; consimțămintele
            se colectează din fișa pacientului.
          </NMDialogDescription>
        </NMDialogHeader>
        <form onSubmit={handleCreate} className="grid gap-3">
          <NMField label="Nume complet" htmlFor="np-name">
            <NMInput
              id="np-name"
              required
              minLength={2}
              placeholder="ex. Maria Ionescu"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </NMField>
          <NMField label="Telefon" htmlFor="np-phone">
            <NMInput
              id="np-phone"
              type="tel"
              placeholder="+40 7xx xxx xxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </NMField>
          <NMField label="Email" htmlFor="np-email">
            <NMInput
              id="np-email"
              type="email"
              placeholder="opțional"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </NMField>
          <div className="grid grid-cols-2 gap-3">
            <NMField label="CNP" htmlFor="np-cnp">
              <NMInput
                id="np-cnp"
                inputMode="numeric"
                maxLength={13}
                placeholder="opțional"
                value={cnp}
                onChange={(e) => setCnp(e.target.value.replace(/\D/g, ""))}
              />
            </NMField>
            <NMField label="Data nașterii" htmlFor="np-dob">
              <NMInput
                id="np-dob"
                type="date"
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
              />
            </NMField>
          </div>
          <NMButton type="submit" disabled={pending}>
            {pending ? "Se salvează…" : "Înregistrează pacientul"}
          </NMButton>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}

export function PatientsView({
  patients,
  q,
  hasMore,
}: {
  patients: PatientRow[];
  q: string;
  hasMore: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState(q);

  function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    const next = query.trim();
    router.push(next ? `/patients?q=${encodeURIComponent(next)}` : "/patients");
  }

  return (
    <div className="grid gap-6">
      <h1 className="font-sans text-2xl font-bold tracking-tight">Pacienți</h1>

      <div className="flex items-center gap-3">
        <form onSubmit={handleSearch} className="relative flex-1">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
          />
          <NMInput
            aria-label="Căutare pacienți"
            placeholder="Căutați după nume sau telefon…"
            className="pl-9"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </form>
        <NewPatientDialog />
      </div>

      {patients.length === 0 && (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          {q
            ? "Niciun rezultat pentru căutarea curentă."
            : "Niciun pacient încă — apar la prima programare sau vizită."}
        </p>
      )}

      {patients.length > 0 && (
        <ul className="grid gap-px border border-border-muted bg-border-muted">
          {patients.map((p) => (
            <li key={p.id} className="bg-card">
              <Link
                href={`/patients/${p.id}`}
                className="flex items-center justify-between gap-4 p-4 transition-colors duration-150 ease-out hover:bg-surface-card"
              >
                <span className="min-w-0">
                  <span className="block truncate font-mono text-sm text-foreground">
                    {p.fullName}
                  </span>
                  <span className="block font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    {p.phone ?? "fără telefon"}
                  </span>
                </span>
                <span className="shrink-0 font-mono text-[11px] uppercase tracking-[0.04em] text-muted-foreground">
                  {p.dateOfBirth
                    ? formatAppTime(p.dateOfBirth, "d MMM yyyy")
                    : ""}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {hasMore && (
        <p className="text-center font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          Se afișează primii {patients.length} — rafinați căutarea.
        </p>
      )}
    </div>
  );
}
