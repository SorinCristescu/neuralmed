"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, CopyPlus, MailX, Plus, Search, UserCheck } from "lucide-react";

import {
  createPatient,
  type PatientRow,
} from "@/features/patients/server/actions";
import { NMButton, nmButtonVariants } from "@/components/nm/button";
import { NMInput } from "@/components/nm/input";
import { cn } from "@/lib/utils";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import {
  EMPTY_NEW_PATIENT,
  NewPatientFields,
  newPatientGap,
  newPatientInput,
  type NewPatientValues,
} from "@/components/features/patients/NewPatientFields";
import { describePatient } from "@/components/features/patients/describePatient";
import { PatientMatchPrompt } from "@/components/features/patients/PatientMatchPrompt";
import { Hint } from "@/components/ui/hint";
import type { PatientCandidate } from "@/features/patients/server/identity";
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

type Found =
  | { kind: "exists"; message: string; patient: PatientCandidate }
  | { kind: "confirm"; message: string; candidates: PatientCandidate[] };

// «Pacient nou» (spec #1, D5–D6): the same form as the booking dialog. The
// server looks first (CNP, then phone and name): a patient the cabinet
// already has is offered — «Deschide fișa» — instead of a second record.
function NewPatientDialog() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [values, setValues] = React.useState<NewPatientValues>(EMPTY_NEW_PATIENT);
  const [found, setFound] = React.useState<Found | null>(null);

  const onOpenChange = (next: boolean) => {
    if (next) {
      setValues(EMPTY_NEW_PATIENT);
      setFound(null);
    }
    setOpen(next);
  };

  async function create(confirmedNew: boolean) {
    const input = newPatientInput(values);
    if (!input) {
      notify.error(newPatientGap(values) ?? "Completați datele pacientului.");
      return;
    }
    setPending(true);
    try {
      const result = await createPatient({ ...input, confirmedNew });
      if (result.ok) {
        notify.success("Pacientul a fost înregistrat.");
        setOpen(false);
        router.push(`/patients/${result.data.id}`);
      } else if (result.error.code === "EXISTS" && "patient" in result.error) {
        setFound({ kind: "exists", message: result.error.message, patient: result.error.patient });
      } else if (result.error.code === "CONFIRM_PATIENT" && "candidates" in result.error) {
        setFound({ kind: "confirm", message: result.error.message, candidates: result.error.candidates });
      } else {
        notify.error(result.error.message);
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMDialogTrigger asChild>
        <NMButton
          className="shrink-0 whitespace-nowrap"
          data-doc="buton-pacient-nou"
          hint="Înregistrați un pacient; nume, telefon și email ajung pentru fișă"
          hintSide="left"
        >
          <Plus aria-hidden /> Pacient nou
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Pacient nou</NMDialogTitle>
          <NMDialogDescription>
            Prenumele, numele, telefonul și emailul ajung pentru fișă. Restul se completează oricând în
            fișă sau din formularele trimise pacientului.
          </NMDialogDescription>
        </NMDialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) void create(false);
          }}
          className="grid gap-4"
        >
          <NewPatientFields
            value={values}
            onChange={(next) => {
              setValues(next);
              setFound(null);
            }}
          />

          {found?.kind === "exists" && (
            <div role="alert" className="grid gap-2 border border-warning bg-warning-soft p-3">
              <p className="text-sm font-medium">{found.message}</p>
              <p className="font-mono text-xs text-muted-foreground">{describePatient(found.patient)}</p>
              <Hint text="Pacientul există deja; deschideți fișa lui în locul uneia noi" side="right">
                <Link
                  href={`/patients/${found.patient.id}`}
                  className={cn(nmButtonVariants({ variant: "ghost", size: "sm" }), "justify-self-start")}
                >
                  Deschide fișa
                </Link>
              </Hint>
            </div>
          )}

          {found?.kind === "confirm" && (
            <PatientMatchPrompt
              message={found.message}
              candidates={found.candidates}
              chooseLabel="Da, deschide fișa"
              pending={pending}
              onChoose={(c) => router.push(`/patients/${c.id}`)}
              onNew={() => void create(true)}
            />
          )}

          <NMDialogFooter>
            <NMButton
              type="submit"
              disabled={pending || found !== null}
              data-doc="salveaza-pacient"
              hint="Se creează fișa; un pacient deja înregistrat vi se arată în loc să fie dublat"
              disabledHint={
                pending
                  ? "Se salvează…"
                  : found?.kind === "exists"
                    ? "Pacientul există deja; deschideți fișa lui"
                    : "Răspundeți întâi: e aceeași persoană?"
              }
            >
              {pending ? "Se salvează…" : "Înregistrează pacientul"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}

/** Which patients the list shows: all, «Posibile duplicate» or «Lipsește emailul». */
export type PatientsFilter = "all" | "duplicates" | "missing-email";

function patientsHref(q: string, page: number, filter: PatientsFilter, mine: boolean) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (mine) params.set("mei", "1");
  if (filter === "duplicates") params.set("dup", "1");
  if (filter === "missing-email") params.set("email", "lipsa");
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/patients?${qs}` : "/patients";
}

export function PatientsView({
  patients,
  q,
  filter,
  mine = false,
  showMine = false,
  showMergeLog = false,
  page,
  pageSize,
  total,
}: {
  patients: PatientRow[];
  q: string;
  /** All, only an open Posibil duplicat, or «Lipsește emailul» (#75). */
  filter: PatientsFilter;
  /** «Pacienții mei» (#130): only the Medic's own patients, combined with the rest. */
  mine?: boolean;
  /** The button is a Medic's only. */
  showMine?: boolean;
  /** The admin and Personalul clinic read the log of joined records. */
  showMergeLog?: boolean;
  page: number;
  pageSize: number;
  total: number;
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
      router.replace(patientsHref(next, 1, filter, mine));
    }, 250);
    return () => clearTimeout(t);
  }, [query, q, filter, mine, router]);

  return (
    <div className="flex h-full min-h-0 flex-col gap-6">
      <div className="shrink-0 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-sans text-2xl font-bold tracking-tight">Pacienți</h1>
          {showMergeLog && (
            <Hint text="Ce fișe au fost unite, de cine și când" side="left">
              <Link href="/patients/uniri" className={cn(nmButtonVariants({ variant: "ghost", size: "sm" }))}>
                Jurnalul unirilor
              </Link>
            </Hint>
          )}
        </div>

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
          {showMine && (
            <Hint text={mine ? "Arătați din nou toți pacienții cabinetului" : "Doar pacienții dumneavoastră: consultați sau programați la dumneavoastră"} side="bottom">
              <Link
                href={patientsHref(q, 1, filter, !mine)}
                aria-pressed={mine}
                data-doc="filtru-pacientii-mei"
                className={cn(
                  nmButtonVariants({ variant: mine ? "dark" : "ghost" }),
                  "shrink-0 whitespace-nowrap",
                )}
              >
                <UserCheck aria-hidden /> Pacienții mei
              </Link>
            </Hint>
          )}
          <Hint text={filter === "duplicates" ? "Arătați din nou toți pacienții" : "Fișele care par să fie aceeași persoană, de verificat și unit"} side="bottom">
            <Link
              href={patientsHref(q, 1, filter === "duplicates" ? "all" : "duplicates", mine)}
              aria-pressed={filter === "duplicates"}
              data-doc="filtru-duplicate"
              className={cn(
                nmButtonVariants({ variant: filter === "duplicates" ? "dark" : "ghost" }),
                "shrink-0 whitespace-nowrap",
              )}
            >
              <CopyPlus aria-hidden /> Posibile duplicate
            </Link>
          </Hint>
          <Hint text={filter === "missing-email" ? "Arătați din nou toți pacienții" : "Pacienții fără email, care nu primesc confirmări și mementouri"} side="bottom">
            <Link
              href={patientsHref(q, 1, filter === "missing-email" ? "all" : "missing-email", mine)}
              aria-pressed={filter === "missing-email"}
              data-doc="filtru-lipseste-emailul"
              className={cn(
                nmButtonVariants({ variant: filter === "missing-email" ? "dark" : "ghost" }),
                "shrink-0 whitespace-nowrap",
              )}
            >
              <MailX aria-hidden /> Lipsește emailul
            </Link>
          </Hint>
          <NewPatientDialog />
        </div>
      </div>

      {patients.length === 0 ? (
        <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
          {filter === "duplicates"
            ? q
              ? "Niciun posibil duplicat pentru căutarea curentă."
              : "Niciun posibil duplicat deschis."
            : filter === "missing-email"
            ? q
              ? "Niciun pacient fără email pentru căutarea curentă."
              : "Toți pacienții au email sau sunt marcați „Fără email”."
            : mine
            ? q
              ? "Niciun pacient de-al dumneavoastră pentru căutarea curentă."
              : "Niciun pacient de-al dumneavoastră încă: apar la prima programare sau consultație cu dumneavoastră."
            : q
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
                    <Hint text="Deschide fișa pacientului" side="right">
                    <Link
                      href={`/patients/${p.id}`}
                      onClick={(e) => e.stopPropagation()}
                      className="hover:underline focus-visible:underline focus-visible:outline-none"
                    >
                      {p.firstName ?? p.fullName}
                    </Link>
                    </Hint>
                    {p.possibleDuplicate && (
                      <Hint text="Seamănă cu altă fișă; deschideți-o ca să le comparați">
                        <span className="ml-2 inline-block bg-warning-soft px-1.5 py-0.5 text-xs font-medium uppercase tracking-[0.04em] text-foreground group-hover:text-foreground">
                          Posibil duplicat
                        </span>
                      </Hint>
                    )}
                  </td>
                  <td className="px-3 py-2 text-foreground group-hover:text-white">
                    {p.familyName ?? "—"}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">
                    {p.phone ?? "—"}
                  </td>
                  <td className="px-3 py-2 text-muted-foreground group-hover:text-white">
                    {p.email ??
                      (p.noEmailReason ? (
                        <Hint text={`${p.noEmailReason}; pacientul nu primește nimic automat pe email`}>
                          <span className="inline-block bg-warning-soft px-1.5 py-0.5 text-xs font-medium uppercase tracking-[0.04em] text-foreground">
                            Fără email
                          </span>
                        </Hint>
                      ) : (
                        "—"
                      ))}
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
            onClick={() => router.push(patientsHref(q, page - 1, filter, mine))}
            hint="Pagina anterioară a listei"
            disabledHint="Sunteți pe prima pagină"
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
            onClick={() => router.push(patientsHref(q, page + 1, filter, mine))}
            hint="Pagina următoare a listei"
            disabledHint="Sunteți pe ultima pagină"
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
