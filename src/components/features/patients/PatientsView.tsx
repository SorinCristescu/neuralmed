"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";

import {
  createPatient,
  type PatientRow,
} from "@/features/patients/server/actions";
import { NMButton } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMField, NMInput } from "@/components/nm/input";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";

// Patients list (TASK-032, PRD § UI/UX — Patients). Server-rendered rows;
// search round-trips through the URL (?q=) so the RSC page re-queries under
// RLS — client-side filtering would silently stop at the 50-row page and
// claim "no results" for a patient that exists. Creation navigates straight
// into the new record where the consent flow lives.

const COLUMNS = [
  "Prenume",
  "Nume",
  "Telefon",
  "Email",
  "Data nașterii",
  "CNP",
] as const;

function NewPatientDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [firstName, setFirstName] = React.useState("");
  const [familyName, setFamilyName] = React.useState("");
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
        firstName,
        familyName,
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
        <NMButton className="shrink-0 whitespace-nowrap" data-doc="buton-pacient-nou">
          <Plus aria-hidden /> Pacient nou
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Pacient nou</NMDialogTitle>
          <NMDialogDescription>
            Toate câmpurile sunt obligatorii; consimțămintele se colectează din
            fișa pacientului.
          </NMDialogDescription>
        </NMDialogHeader>
        <form onSubmit={handleCreate} className="grid gap-3">
          <div className="grid grid-cols-2 gap-3">
            <NMField label="Prenume" htmlFor="np-first">
              <NMInput
                id="np-first"
                required
                minLength={2}
                maxLength={120}
                placeholder="ex. Maria"
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
            </NMField>
            <NMField label="Nume de familie" htmlFor="np-family">
              <NMInput
                id="np-family"
                required
                minLength={2}
                maxLength={120}
                placeholder="ex. Ionescu"
                value={familyName}
                onChange={(e) => setFamilyName(e.target.value)}
              />
            </NMField>
          </div>
          <NMField label="Telefon" htmlFor="np-phone">
            <NMInput
              id="np-phone"
              type="tel"
              required
              placeholder="+40 7xx xxx xxx"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </NMField>
          <NMField label="Email" htmlFor="np-email">
            <NMInput
              id="np-email"
              type="email"
              required
              placeholder="nume@exemplu.ro"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </NMField>
          <div className="grid grid-cols-2 gap-3">
            <NMField label="CNP" htmlFor="np-cnp">
              <NMInput
                id="np-cnp"
                inputMode="numeric"
                required
                minLength={13}
                maxLength={13}
                placeholder="13 cifre"
                value={cnp}
                onChange={(e) => setCnp(e.target.value.replace(/\D/g, ""))}
              />
            </NMField>
            <NMField label="Data nașterii" htmlFor="np-dob">
              <NMInput
                id="np-dob"
                type="date"
                required
                value={dateOfBirth}
                onChange={(e) => setDateOfBirth(e.target.value)}
              />
            </NMField>
          </div>
          <NMDialogFooter>
            <NMButton type="submit" disabled={pending} data-doc="salveaza-pacient">
              {pending ? "Se salvează…" : "Înregistrează pacientul"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}

function patientsHref(q: string, page: number) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/patients?${qs}` : "/patients";
}

export function PatientsView({
  patients,
  q,
  page,
  pageSize,
  total,
  canCreate = true,
}: {
  patients: PatientRow[];
  q: string;
  page: number;
  pageSize: number;
  total: number;
  /** «Pacient nou» stays with the clinical roles until ticket #8. */
  canCreate?: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = React.useState(q);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // Debounced auto-search: the query lives in the URL, so typing re-runs the
  // RLS-scoped server query rather than filtering the loaded page — filtering
  // client-side would stop at this page and claim "no results" for a patient
  // who is simply on page 3. `replace` (not `push`) keeps one history entry
  // per visit instead of one per keystroke burst, and a new query always
  // returns to page 1 (page 3 of the previous result set means nothing).
  React.useEffect(() => {
    const next = query.trim();
    if (next === q) return;
    const t = setTimeout(() => {
      router.replace(patientsHref(next, 1));
    }, 250);
    return () => clearTimeout(t);
  }, [query, q, router]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      <div className="shrink-0 space-y-6">
        <h1 className="font-sans text-2xl font-bold tracking-tight">Pacienți</h1>

        <div className="flex items-center gap-3">
          <form
            onSubmit={(e) => e.preventDefault()}
            className="relative flex-1"
            role="search"
          >
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            />
            <NMInput
              type="search"
              aria-label="Căutare pacienți"
              data-doc="cautare-pacienti"
              placeholder="Căutați după nume, telefon, email sau CNP…"
              className="pl-9"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>
          {canCreate && <NewPatientDialog />}
        </div>
      </div>

      {patients.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          {q
            ? "Niciun rezultat pentru căutarea curentă."
            : "Niciun pacient încă — apar la prima programare sau vizită."}
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto border border-border-muted bg-card">
          <table className="w-full text-left font-mono text-sm" data-doc="lista-pacienti">
            {/* The background sits on the th cells, not the thead: a
                background painted on thead/tr is not reliably rendered, and
                the rows scrolling underneath show through the sticky row. */}
            <thead className="sticky top-0 z-10">
              <tr>
                {COLUMNS.map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className="border-b border-border-muted bg-card px-3 py-2 text-[11px] font-medium uppercase tracking-[0.04em] text-faint"
                  >
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {patients.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => router.push(`/patients/${p.id}`)}
                  className="group cursor-pointer border-b border-border-muted transition-colors duration-150 ease-out last:border-0 hover:bg-primary"
                >
                  {/* A real link in the first cell keeps the row reachable by
                      keyboard and open-in-new-tab; the row onClick is only a
                      convenience on top of it. */}
                  <td className="px-3 py-2 text-foreground group-hover:text-white">
                    <Link
                      href={`/patients/${p.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="hover:underline focus-visible:underline focus-visible:outline-none"
                    >
                      {p.firstName ?? p.fullName}
                    </Link>
                  </td>
                  <td className="px-3 py-2 text-foreground group-hover:text-white">
                    {p.familyName ?? "—"}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">
                    {p.phone ?? "—"}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">
                    {p.email ?? "—"}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">
                    {p.dateOfBirth
                      ? formatAppTime(p.dateOfBirth, "d MMM yyyy")
                      : "—"}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted-foreground group-hover:text-white">
                    {p.cnp ?? "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {total > 0 && (
        <div className="flex shrink-0 items-center gap-3 font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
          <NMButton
            variant="ghost"
            size="sm"
            disabled={page <= 1}
            onClick={() => router.push(patientsHref(q, page - 1))}
          >
            <ChevronLeft aria-hidden /> Înapoi
          </NMButton>
          <span className="tabular-nums whitespace-nowrap">
            Pagina {page} din {totalPages}
          </span>
          <NMButton
            variant="ghost"
            size="sm"
            disabled={page >= totalPages}
            onClick={() => router.push(patientsHref(q, page + 1))}
          >
            Înainte <ChevronRight aria-hidden />
          </NMButton>
          {/* Kept beside the controls rather than pushed right: the floating
              help widget sits over the bottom-right corner. */}
          <span className="whitespace-nowrap">
            {(page - 1) * pageSize + 1}–{(page - 1) * pageSize + patients.length}{" "}
            din {total}
          </span>
        </div>
      )}
    </div>
  );
}
