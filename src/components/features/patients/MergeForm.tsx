"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { NMButton, nmButtonVariants } from "@/components/nm/button";
import { NMField, NMInput } from "@/components/nm/input";
import { Hint } from "@/components/ui/hint";
import { mergeIdentity, typedNameMatches, type MergeChoices, type MergeRecord } from "@/features/patients/merge";
import { mergePatients } from "@/features/patients/server/merge-actions";
import { notify } from "@/lib/toast";
import { cn } from "@/lib/utils";

// Unirea fișelor (spec #1, D16): the two records side by side, the person
// picks the value wherever both differ, and confirms by typing the whole name
// the Fișa principală will carry. Irreversible.

type Side = MergeRecord & { id: string };

export function MergeForm({ keep, absorb }: { keep: Side; absorb: Side }) {
  const router = useRouter();
  const [choices, setChoices] = React.useState<MergeChoices>({});
  const [typed, setTyped] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const outcome = mergeIdentity(keep, absorb, choices);
  const confirmed = typedNameMatches(typed, outcome.fullName);

  async function merge() {
    setPending(true);
    try {
      const result = await mergePatients({ keepId: keep.id, absorbId: absorb.id, choices, typedName: typed });
      if (!result.ok) {
        notify.error(result.error);
        return;
      }
      notify.success("Fișele au fost unite.");
      router.push(`/patients/${result.keptId}`);
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Rămâne <span className="font-medium text-foreground">{keep.fullName}</span> (Fișa principală). Programările,
          vizitele, formularele și datele clinice ale fișei <span className="font-medium text-foreground">{absorb.fullName}</span>{" "}
          trec pe ea, iar fișa aceasta dispare.
        </p>
        <Hint text="Păstrați cealaltă fișă ca principală; aceasta trece pe ea" side="left">
          <Link
            href={`/patients/${absorb.id}/unire?cu=${keep.id}`}
            className={cn(nmButtonVariants({ variant: "ghost", size: "sm" }))}
          >
            Inversează fișa principală
          </Link>
        </Hint>
      </div>

      {outcome.blocked && (
        <p role="alert" className="border border-destructive bg-danger-soft p-3 text-sm">
          {outcome.blocked}
        </p>
      )}

      <div className="overflow-x-auto border border-border-muted">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
              <th scope="col" className="px-3 py-2 font-medium">Câmp</th>
              <th scope="col" className="px-3 py-2 font-medium">Fișa principală</th>
              <th scope="col" className="px-3 py-2 font-medium">Fișa care se unește</th>
            </tr>
          </thead>
          <tbody>
            {outcome.rows.map((r) => (
              <tr key={r.field} className="border-t border-border-muted align-top">
                <th scope="row" className="px-3 py-2 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  {r.label}
                </th>
                {(["keep", "absorb"] as const).map((side) => {
                  const value = side === "keep" ? r.keep : r.absorb;
                  const chosen = r.from === side && value !== null && value.trim() !== "";
                  return (
                    <td key={side} className={cn("px-3 py-2 break-words", chosen ? "font-medium text-foreground" : "text-faint")}>
                      {r.conflict ? (
                        <label className="flex items-start gap-2">
                          <input
                            type="radio"
                            name={`camp-${r.field}`}
                            checked={r.from === side}
                            onChange={() => setChoices((c) => ({ ...c, [r.field]: side }))}
                            className="mt-1"
                          />
                          <span>{value}</span>
                        </label>
                      ) : (
                        (value ?? "—")
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-faint">
        Valoarea îngroșată rămâne în fișă. Unde ambele fișe au valori diferite, alegeți una.
      </p>

      <form
        className="grid gap-3 border border-destructive p-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (confirmed && !pending && !outcome.blocked) void merge();
        }}
      >
        <p className="text-sm">
          Unirea nu se poate anula. Pentru confirmare, tastați numele complet al fișei care rămâne:{" "}
          <span className="font-mono font-medium">{outcome.fullName}</span>
        </p>
        <NMField label="Numele complet" htmlFor="unire-nume">
          <NMInput id="unire-nume" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </NMField>
        <div className="flex flex-wrap justify-end gap-2">
          <Hint text="Înapoi la fișă, fără să uniți nimic">
            <Link href={`/patients/${keep.id}`} className={cn(nmButtonVariants({ variant: "ghost" }))}>
              Renunță
            </Link>
          </Hint>
          <NMButton
            type="submit"
            variant="danger"
            disabled={!confirmed || pending || outcome.blocked !== null}
            hint="Cele două fișe devin una; unirea nu se poate anula"
            disabledHint={
              outcome.blocked !== null
                ? "Unirea e blocată; motivul e scris mai sus"
                : pending
                  ? "Se unesc…"
                  : "Tastați întâi numele complet al fișei care rămâne"
            }
          >
            {pending ? "Se unesc…" : "Unește fișele"}
          </NMButton>
        </div>
      </form>
    </div>
  );
}
