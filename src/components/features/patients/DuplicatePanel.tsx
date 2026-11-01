"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CopyPlus, Search } from "lucide-react";

import { describePatient } from "@/components/features/patients/describePatient";
import { NMButton, nmButtonVariants } from "@/components/nm/button";
import {
  NMDialog,
  NMDialogContent,
  NMDialogDescription,
  NMDialogFooter,
  NMDialogHeader,
  NMDialogTitle,
  NMDialogTrigger,
} from "@/components/nm/dialog";
import { NMInput } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import { flagDuplicate, rejectDuplicate } from "@/features/patients/server/duplicate-actions";
import type { FlagReason } from "@/features/patients/server/duplicates";
import type { PatientCandidate } from "@/features/patients/server/identity";
import { searchPatientsForBooking } from "@/features/schedule/server/actions";
import { formatAppTime } from "@/lib/datetime";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Posibil duplicat on the Fișă (spec #1, D14–D15): who this patient may be,
// why, and «Nu sunt aceeași persoană». Unirea fișelor (#13) joins here later.

export type DuplicateNotice = {
  id: string;
  reason: FlagReason | null;
  /** Who flagged it by hand (null: the system). */
  flaggedByName: string | null;
  createdAt: string;
  other: PatientCandidate;
};

const REASON_LABEL: Record<FlagReason, string> = {
  "unsure-match": "Recepția AI nu l-a putut potrivi sigur",
  "same-phone": "Același telefon, nume asemănător",
  "same-name-dob": "Același nume, aceeași dată a nașterii",
};

/** Why and when the pair was flagged, as the Fișă says it. */
export function flagLine(n: DuplicateNotice): string {
  const by = n.reason ? REASON_LABEL[n.reason] : `Semnalat de ${n.flaggedByName ?? "un membru al cabinetului"}`;
  return `${by} · ${formatAppTime(n.createdAt, "d MMM yyyy")}`;
}

export function DuplicateNotices({
  notices,
  patientId,
  canMerge = false,
}: {
  notices: DuplicateNotice[];
  /** The record shown: the Fișa principală a merge starts from. */
  patientId?: string;
  /** Personalul clinic joins records (D16); everyone else only flags and rejects. */
  canMerge?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = React.useState<string | null>(null);
  if (notices.length === 0) return null;

  async function reject(id: string) {
    setPending(id);
    try {
      const result = await rejectDuplicate({ pairId: id });
      if (result.ok) notify.success("Semnalarea a fost respinsă. Perechea nu mai e propusă.");
      else notify.error(result.error.message);
      router.refresh();
    } finally {
      setPending(null);
    }
  }

  return (
    <section aria-label="Posibile duplicate" className="grid gap-px border border-warning bg-warning">
      {notices.map((n) => (
        <div
          key={n.id}
          className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 bg-warning-soft p-3"
          data-doc="posibil-duplicat"
        >
          <div className="grid min-w-0 gap-0.5">
            <p className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
              Posibil duplicat · {flagLine(n)}
            </p>
            <p className="text-sm">
              Poate fi aceeași persoană cu{" "}
              <Hint text="Deschide cealaltă fișă, ca să le comparați">
                <Link href={`/patients/${n.other.id}`} className="font-medium underline underline-offset-2">
                  {n.other.fullName}
                </Link>
              </Hint>{" "}
              <span className="font-mono text-xs text-muted-foreground">({describePatient(n.other)})</span>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canMerge && patientId && (
              <Hint text="Alegeți ce date păstrați din fiecare fișă, apoi le uniți într-una singură">
                <Link
                  href={`/patients/${patientId}/unire?cu=${n.other.id}`}
                  className={nmButtonVariants({ variant: "ghost", size: "sm" })}
                  data-doc="uneste-fisele"
                >
                  Unește fișele
                </Link>
              </Hint>
            )}
            <NMButton
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending !== null}
              onClick={() => void reject(n.id)}
              hint="Semnul dispare de pe ambele fișe; ele rămân separate"
            >
              {pending === n.id ? "Se salvează…" : "Nu sunt aceeași persoană"}
            </NMButton>
          </div>
        </div>
      ))}
    </section>
  );
}

/** A member flags this patient and another as a Posibil duplicat. */
export function FlagDuplicateDialog({ patientId, patientName }: { patientId: string; patientName: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<PatientCandidate[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [chosen, setChosen] = React.useState<PatientCandidate | null>(null);
  const [pending, setPending] = React.useState(false);

  React.useEffect(() => {
    const q = query.trim();
    if (q.length < 2) return;
    let live = true;
    const timer = setTimeout(() => {
      setSearching(true);
      void searchPatientsForBooking({ q })
        .then((res) => live && setResults(res.ok ? res.patients.filter((p) => p.id !== patientId) : []))
        .catch(() => live && setResults([]))
        .finally(() => live && setSearching(false));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, patientId]);

  const onOpenChange = (next: boolean) => {
    if (next) {
      setQuery("");
      setResults([]);
      setChosen(null);
    }
    setOpen(next);
  };

  async function flag() {
    if (!chosen) return;
    setPending(true);
    try {
      const result = await flagDuplicate({ patientId, otherId: chosen.id });
      if (result.ok) {
        notify.success("Semnalat ca posibil duplicat.");
        setOpen(false);
        router.refresh();
      } else {
        notify.error(result.error.message);
      }
    } finally {
      setPending(false);
    }
  }

  const q = query.trim();
  const shown = q.length >= 2 ? results : [];
  return (
    <NMDialog open={open} onOpenChange={onOpenChange}>
      <NMDialogTrigger asChild>
        <NMButton
          type="button"
          variant="ghost"
          size="sm"
          data-doc="semnaleaza-duplicat"
          hint="Marcați că alt pacient pare aceeași persoană; nimic nu se unește"
        >
          <CopyPlus aria-hidden /> Semnalează duplicat
        </NMButton>
      </NMDialogTrigger>
      <NMDialogContent>
        <NMDialogHeader>
          <NMDialogTitle>Semnalează un posibil duplicat</NMDialogTitle>
          <NMDialogDescription>
            Alegeți pacientul care ar putea fi aceeași persoană cu {patientName}. Semnul apare pe ambele fișe;
            nimic nu se unește.
          </NMDialogDescription>
        </NMDialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!pending) void flag();
          }}
        >
          <div className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-faint"
            />
            <NMInput
              value={query}
              onChange={(e) => {
                // Results of the previous words are never offered for the new ones.
                setQuery(e.target.value);
                setResults([]);
                setChosen(null);
              }}
              placeholder="Căutați după nume, telefon sau CNP"
              aria-label="Caută pacientul"
              className="pl-9"
              autoComplete="off"
            />
          </div>
          {shown.length > 0 && (
            <ul className="max-h-56 divide-y divide-border-muted overflow-y-auto border border-border-muted">
              {shown.map((p) => (
                <li key={p.id}>
                  <Hint text="Alegeți acest pacient" side="right">
                    <button
                      type="button"
                      aria-pressed={chosen?.id === p.id}
                      onClick={() => setChosen(p)}
                      className={cn(
                        "flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left",
                        "hover:bg-surface-card focus-visible:bg-surface-card focus-visible:outline-none",
                        chosen?.id === p.id && "bg-primary-soft",
                      )}
                    >
                      <span className="text-sm font-medium">{p.fullName}</span>
                      <span className="font-mono text-xs text-muted-foreground">{describePatient(p)}</span>
                    </button>
                  </Hint>
                </li>
              ))}
            </ul>
          )}
          <p role="status" className="font-mono text-xs text-muted-foreground empty:hidden">
            {q.length < 2
              ? ""
              : searching && shown.length === 0
                ? "Se caută…"
                : shown.length === 0
                  ? `Niciun alt pacient „${q}” în cabinet.`
                  : ""}
          </p>
          <NMDialogFooter>
            <NMButton
              type="submit"
              disabled={!chosen || pending}
              hint="Semnul apare pe ambele fișe, până când cineva le unește sau îl respinge"
              disabledHint={pending ? "Se salvează…" : "Alegeți întâi pacientul din listă"}
            >
              {pending ? "Se salvează…" : "Semnalează"}
            </NMButton>
          </NMDialogFooter>
        </form>
      </NMDialogContent>
    </NMDialog>
  );
}
