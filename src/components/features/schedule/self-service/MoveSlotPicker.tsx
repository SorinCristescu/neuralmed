"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { NMButton, nmButtonVariants } from "@/components/nm/button";
import type { KeyActionResult } from "@/features/schedule/server/action-link";
import type { MoveDay } from "@/features/schedule/move-days";
import { cn } from "@/lib/utils";

// «Mut»: pick a day, then an hour; «Da, mut» is the only press that moves.
// Shared by the e-mail's page (#72) and the patient portal (#86), each with
// its own server action bound to the Programare.

type Props = {
  onMove: (startsAt: string) => Promise<KeyActionResult>;
  /** Said when the Programare is not found (an old link, or not the account's). */
  invalidLine?: string;
  days: MoveDay[];
  backHref: string;
  /** Said when the move fails, e.g. "Sunați la cabinet, la …". */
  callLine: string;
};

const FAILED: Record<Exclude<KeyActionResult, { ok: true }>["reason"], string> = {
  invalid: "Linkul nu mai este valid.",
  closed: "Programarea nu mai poate fi mutată de aici.",
  too_late: "Termenul pentru mutare a trecut.",
  unavailable: "Ora aleasă tocmai a fost ocupată. Alegeți altă oră.",
};

export function MoveSlotPicker({ onMove, invalidLine, days, backHref, callLine }: Props) {
  const router = useRouter();
  const [dayId, setDayId] = React.useState(days[0]?.id);
  const [picked, setPicked] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const day = days.find((d) => d.id === dayId) ?? days[0];
  const pickedTime = day?.times.find((t) => t.startsAt === picked);

  async function move() {
    if (!picked) return;
    setBusy(true);
    setError(null);
    try {
      const res = await onMove(picked);
      if (res.ok) {
        router.push(`${backHref}?mutata=1`);
        return;
      }
      const why = res.reason === "invalid" && invalidLine ? invalidLine : FAILED[res.reason];
      setError(res.reason === "unavailable" ? FAILED.unavailable : `${why} ${callLine}`);
      setPicked(null);
      router.refresh();
    } catch {
      setError(`Nu am putut salva. Încercați din nou. ${callLine}`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5">
      <div className="grid gap-2">
        <p className="text-sm font-medium" id="move-day">
          Ziua
        </p>
        <div role="group" aria-labelledby="move-day" className="flex flex-wrap gap-2">
          {days.map((d) => (
            <NMButton
              key={d.id}
              type="button"
              size="sm"
              variant={d.id === day?.id ? "primary" : "ghost"}
              aria-pressed={d.id === day?.id}
              onClick={() => {
                setDayId(d.id);
                setPicked(null);
              }}
              disabled={busy}
            >
              {d.label}
            </NMButton>
          ))}
        </div>
      </div>
      {day && (
        <div className="grid gap-2">
          <p className="text-sm font-medium" id="move-time">
            Ora
          </p>
          <div role="group" aria-labelledby="move-time" className="grid grid-cols-4 gap-2 sm:grid-cols-5">
            {day.times.map((t) => (
              <NMButton
                key={t.startsAt}
                type="button"
                size="sm"
                variant={t.startsAt === picked ? "primary" : "ghost"}
                aria-pressed={t.startsAt === picked}
                onClick={() => setPicked(t.startsAt)}
                disabled={busy}
              >
                {t.label}
              </NMButton>
            ))}
          </div>
        </div>
      )}
      {pickedTime && day ? (
        <div className="grid gap-3 border border-border-muted p-4">
          <p className="text-sm">
            Mutați programarea pe {day.longLabel}, ora {pickedTime.label}? Ora veche se eliberează.
          </p>
          <div className="flex flex-wrap gap-2">
            <NMButton type="button" onClick={() => void move()} disabled={busy}>
              {busy ? "Se mută…" : "Da, mut"}
            </NMButton>
            <NMButton type="button" variant="ghost" onClick={() => setPicked(null)} disabled={busy}>
              Altă oră
            </NMButton>
          </div>
        </div>
      ) : (
        <Link href={backHref} className={cn(nmButtonVariants({ variant: "link" }), "justify-self-start px-0")}>
          Înapoi la programare
        </Link>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
