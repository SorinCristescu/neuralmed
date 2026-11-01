import Link from "next/link";
import { eq } from "drizzle-orm";

import { listMergesForContext } from "@/features/patients/server/merge";
import { getPracticeContext } from "@/lib/auth/context";
import { formatAppTime } from "@/lib/datetime";
import { db1 } from "@/lib/db/tier1/client";
import { members } from "@/lib/db/tier1/schema";
import { Hint } from "@/components/ui/hint";

export const metadata = { title: "Jurnalul unirilor" };

// Jurnalul unirilor (spec #1, user story 55): who joined which records and
// when. The admin and Personalul clinic read it.
export default async function MergeLogPage() {
  const ctx = await getPracticeContext();
  const [entries, memberRows] = await Promise.all([
    listMergesForContext(ctx),
    db1.select({ id: members.id, name: members.displayName }).from(members).where(eq(members.practiceId, ctx.practiceId)),
  ]);
  if (!entries) {
    return (
      <main className="flex flex-1 flex-col items-center justify-center p-8">
        <p className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Jurnalul unirilor e deschis administratorului și Personalului clinic.
        </p>
      </main>
    );
  }
  const memberName = new Map(memberRows.map((m) => [m.id, m.name]));

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid gap-6 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">Pacienți</p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Jurnalul unirilor</h1>
        </header>
        {entries.length === 0 ? (
          <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
            Nicio unire de fișe încă.
          </p>
        ) : (
          <div className="overflow-x-auto border border-border-muted bg-card">
            <table className="w-full text-left text-sm" data-doc="jurnal-uniri">
              <thead>
                <tr className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  <th scope="col" className="border-b border-border-muted px-3 py-2 font-medium">Când</th>
                  <th scope="col" className="border-b border-border-muted px-3 py-2 font-medium">Cine</th>
                  <th scope="col" className="border-b border-border-muted px-3 py-2 font-medium">Fișa principală</th>
                  <th scope="col" className="border-b border-border-muted px-3 py-2 font-medium">Fișa unită</th>
                  <th scope="col" className="border-b border-border-muted px-3 py-2 font-medium">Rânduri mutate</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((e) => (
                  <tr key={e.id} className="border-b border-border-muted last:border-0">
                    <td className="px-3 py-2 font-mono text-xs">{formatAppTime(e.mergedAt, "d MMM yyyy, HH:mm")}</td>
                    <td className="px-3 py-2">{(e.mergedBy && memberName.get(e.mergedBy)) ?? "—"}</td>
                    <td className="px-3 py-2">
                      {e.keptName ? (
                        <Hint text="Deschide fișa rămasă după unire" side="right">
                          <Link href={`/patients/${e.keptId}`} className="underline underline-offset-2">
                            {e.keptName}
                          </Link>
                        </Hint>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-3 py-2">{e.absorbedName}</td>
                    <td className="px-3 py-2 font-mono text-xs tabular-nums">{e.movedRows}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </main>
  );
}
