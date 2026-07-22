import Link from "next/link";
import { notFound } from "next/navigation";

import { getReportsOverview } from "@/features/reports/server/actions";

export const metadata = { title: "Rapoarte" };

// Reports (TASK-069/070, reports-and-notifications §2). The overview action
// already assembled ONLY the role-appropriate sections; this page renders
// what it got. Current-month window; exports per report via /reports/export.

const money = (cents: number) => `${(cents / 100).toLocaleString("ro-RO")} RON`;

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-3">
      <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string | number | null }) {
  return (
    <div className="grid gap-0.5 border border-border-muted bg-card p-4">
      <span className="font-mono text-[10px] uppercase tracking-[0.04em] text-faint">
        {label}
      </span>
      <span className="text-xl font-bold tabular-nums">{value ?? "—"}</span>
    </div>
  );
}

function ExportLink({ href, label }: { href: string; label: string }) {
  return (
    <a
      href={href}
      className="border border-border px-3 py-1.5 text-xs font-medium hover:bg-primary hover:text-white"
    >
      {label}
    </a>
  );
}

export default async function ReportsPage() {
  const overview = await getReportsOverview();
  if (!overview) notFound();
  const { clinical, operational, financial } = overview;

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="grid max-w-4xl gap-8 p-8">
        <header className="grid gap-1">
          <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
            Rapoarte · luna curentă
          </p>
          <h1 className="font-sans text-2xl font-bold tracking-tight">Rapoarte</h1>
          <p className="text-sm text-muted-foreground">
            Tendințele pe 6 luni sunt în{" "}
            <Link href="/reports/dashboard" className="underline underline-offset-4">
              tabloul de bord
            </Link>
            .
          </p>
        </header>

        {clinical && (
          <Section title="Clinic — doar pacienții dumneavoastră">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Vizite" value={clinical.activity.totalVisits} />
              <Stat label="Confirmate" value={clinical.activity.confirmedVisits} />
              <Stat
                label="Timp mediu documentare (min)"
                value={clinical.activity.avgDocumentationMin}
              />
              <Stat label="Rețete emise" value={clinical.prescriptionsCount} />
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat
                label="Schițe AI neschimbate %"
                value={clinical.quality.unchangedPct}
              />
              <Stat
                label="Editate ușor %"
                value={clinical.quality.lightlyEditedPct}
              />
              <Stat
                label="Editate semnificativ %"
                value={clinical.quality.significantlyEditedPct}
              />
            </div>
            {clinical.recall.length > 0 && (
              <p className="text-sm text-muted-foreground">
                {clinical.recall.length} pacienți fără vizită în ultimele 6 luni.
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <ExportLink href="/reports/export/clinical-activity" label="Activitate (xlsx)" />
              <ExportLink href="/reports/export/extraction-quality" label="Calitate AI (xlsx)" />
              <ExportLink href="/reports/export/recall" label="Recall (xlsx)" />
              <ExportLink href="/reports/export/prescriptions" label="Rețete (xlsx)" />
            </div>
          </Section>
        )}

        {operational && (
          <Section title="Operațional — agregat, fără conținut clinic">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label="Programări" value={operational.scheduling.total} />
              <Stat
                label="Rată neprezentare %"
                value={operational.scheduling.noShowRatePct}
              />
              <Stat label="Anulate" value={operational.scheduling.cancelled} />
              {operational.reception && (
                <Stat
                  label="Conversații preluate de om"
                  value={operational.reception.handedOffToHuman}
                />
              )}
            </div>
            {operational.utilization.length > 0 && (
              <ul className="grid gap-1 text-sm text-muted-foreground">
                {operational.utilization.map((u) => (
                  <li key={u.physicianName} className="flex justify-between gap-2">
                    <span>{u.physicianName}</span>
                    <span className="tabular-nums">
                      {u.appointments} programări · {u.bookedHours}h
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              <ExportLink href="/reports/export/scheduling" label="Programări (xlsx)" />
              <ExportLink href="/reports/export/utilization" label="Utilizare (xlsx)" />
              {overview.canExportTeamActivity && (
                <ExportLink href="/reports/export/team-activity" label="Activitate echipă (csv)" />
              )}
            </div>
          </Section>
        )}

        {financial && (
          <Section title="Financiar">
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label="Emis" value={money(financial.revenue.totalCents)} />
              <Stat label="Încasat" value={money(financial.revenue.paidCents)} />
              <Stat
                label="De încasat"
                value={money(financial.collections.outstandingCents)}
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <ExportLink href="/reports/export/revenue" label="Venituri (xlsx)" />
              <ExportLink href="/reports/export/collections" label="Încasări (xlsx)" />
            </div>
          </Section>
        )}

        {(overview.canExportAccessLog || overview.canExportConsents) && (
          <Section title="Conformitate & audit">
            <div className="flex flex-wrap gap-2">
              {overview.canExportAccessLog && (
                <ExportLink href="/reports/export/access-log" label="Jurnal de acces (csv)" />
              )}
              {overview.canExportConsents && (
                <ExportLink href="/reports/export/consents" label="Consimțăminte (xlsx)" />
              )}
            </div>
          </Section>
        )}
      </div>
    </main>
  );
}
