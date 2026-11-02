import Link from "next/link";

import { TeleconsultSpecialtiesTable } from "@/components/features/telemedicine/TeleconsultSpecialtiesTable";
import { listTelemedicineCabinets } from "@/features/telemedicine/server/cabinets";
import { DecideReport } from "@/components/features/telemedicine/reports/DecideReport";
import { ReportFacts } from "@/components/features/telemedicine/reports/ReportFacts";
import { DECISION_LABEL, REPORT_REASONS, reportStage } from "@/features/telemedicine/reports";
import { callQuality, listReports } from "@/features/telemedicine/server/reports";
import { listTeleconsultSpecialties } from "@/features/telemedicine/server/specialties";
import { requirePlatformCap } from "@/lib/auth/platform-context";
import { cn } from "@/lib/utils";

export const metadata = { title: "Teleconsultații" };

// Platformă › Teleconsultații (#250, docs/plans/telemedicina.md): the cabinets
// that turned Telemedicina on (their admin does it alone, Q-A1) and the
// specialties of HG 1133/2022 with the Platform's switches; the «Nu s-a
// ținut» reports the Platform decides (Q-E2) and the call quality (Q-E1),
// counts and durations without content (#256). Plățile arrive in Faza B.

const TABS = [
  { key: "cabinete", label: "Cabinete" },
  { key: "semnalari", label: "Semnalări" },
  { key: "calitate", label: "Calitate" },
  { key: "specialitati", label: "Specialități" },
] as const;
type Tab = (typeof TABS)[number]["key"];

const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString("ro-RO", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Bucharest" });

export default async function PlatformTelemedicinePage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const ctx = await requirePlatformCap("telemedicine");
  const { tab: rawTab } = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === rawTab) ? (rawTab as Tab) : "cabinete";

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <header className="grid shrink-0 gap-1">
          <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">Teleconsultații</h1>
          <p className="text-sm text-muted-foreground">
            Cabinetele care au pornit telemedicina, semnalările „Nu s-a ținut”, calitatea apelurilor și specialitățile
            din HG 1133/2022 în care se pot oferi Teleconsultații.
          </p>
        </header>
        <nav aria-label="Secțiuni" className="flex shrink-0 gap-6 border-b border-border-muted">
          {TABS.map((t) => (
            <Link
              key={t.key}
              href={`/platform/telemedicine?tab=${t.key}`}
              aria-current={tab === t.key ? "page" : undefined}
              className={cn(
                "pb-2 font-mono text-xs uppercase tracking-[0.04em]",
                tab === t.key ? "text-foreground shadow-[inset_0_-2px_0_var(--color-primary)]" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </Link>
          ))}
        </nav>
        {tab === "cabinete" ? (
          <CabinetsTab />
        ) : tab === "semnalari" ? (
          <ReportsTab canDecide={ctx.isSuperAdmin} />
        ) : tab === "calitate" ? (
          <QualityTab />
        ) : (
          <SpecialtiesTab canEdit={ctx.isSuperAdmin} />
        )}
      </div>
    </main>
  );
}

async function CabinetsTab() {
  const cabinets = await listTelemedicineCabinets();
  if (cabinets.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Niciun cabinet nu a pornit telemedicina.
      </p>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-auto overscroll-contain border border-border-muted">
      <table className="w-full border-collapse">
        <thead className="sticky top-0 z-10 bg-card shadow-[inset_0_-1px_0_var(--color-border-muted)]">
          <tr className="text-left">
            {["Cabinet", "Pornită", "De către", "Medici aleși", "Medici gata"].map((h) => (
              <th key={h} scope="col" className="p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {cabinets.map((c) => (
            <tr key={c.practiceId} className="border-b border-dashed border-border-muted align-middle">
              <td className="p-3 text-sm">
                <Link href={`/platform/clients/${c.practiceId}`} className="hover:underline">
                  {c.name}
                </Link>
              </td>
              <td className="whitespace-nowrap p-3 font-mono text-xs text-muted-foreground">
                {c.enabledAt ? fmtDate(c.enabledAt) : "—"}
              </td>
              <td className="p-3 font-mono text-xs">{c.enabledByName ?? "—"}</td>
              <td className="p-3 font-mono text-xs">{c.doctorsPicked}</td>
              <td className="p-3 font-mono text-xs">
                {c.doctorsReady}
                {c.doctorsReady < c.doctorsPicked && (
                  <span className="ml-2 text-muted-foreground">({c.doctorsPicked - c.doctorsReady} fără apel de test)</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function SpecialtiesTab({ canEdit }: { canEdit: boolean }) {
  const rows = await listTeleconsultSpecialties();
  return (
    <>
      <p className="shrink-0 text-sm text-muted-foreground">
        Cele 51 de specialități din HG 1133/2022, Anexa 1, art. 2, pe {rows.length} de rânduri: hematologia și oncologia
        pediatrică au un singur cod în catalog. „Prima consultație la cabinet obligatorie” pregătește
        normele de la art. 30¹²: când e pornită, pacientul fără o consultație anterioară la acel cabinet nu poate alege
        „Video”.{canEdit ? "" : " Doar superAdmin poate schimba comutatoarele."}
      </p>
      <TeleconsultSpecialtiesTable rows={rows} canEdit={canEdit} />
    </>
  );
}

async function ReportsTab({ canDecide }: { canDecide: boolean }) {
  const reports = await listReports();
  if (reports.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Nicio semnalare „Nu s-a ținut”.
      </p>
    );
  }
  return (
    <ul className="grid min-h-0 flex-1 content-start gap-3 overflow-auto" data-doc="semnalari-platforma">
      {reports.map((r) => {
        const stage = reportStage(r);
        return (
          <li key={r.appointmentId} className="grid gap-3 border border-border-muted bg-card p-4 lg:grid-cols-[1fr_1fr_16rem]">
            <div className="grid content-start gap-1 text-sm">
              <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                {r.practiceName} · {fmtDate(r.startsAt)} · {r.physicianName}
              </p>
              <p className="font-medium">Pacientul: {REPORT_REASONS[r.reason]}</p>
              {r.patientNote && <p>{r.patientNote}</p>}
              <p className="text-muted-foreground">
                Cabinetul: {r.cabinetVersion ?? "nu a răspuns încă"}
              </p>
            </div>
            <ReportFacts facts={r.facts} />
            <div className="grid content-start gap-2">
              {stage === "decided" ? (
                <p className="text-sm">
                  <b>{DECISION_LABEL[r.decision!]}</b>
                  {r.decisionNote ? ` · ${r.decisionNote}` : ""}
                </p>
              ) : (
                <>
                  <p className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                    {stage === "cabinet" ? "Așteaptă cabinetul" : "De decis"}
                  </p>
                  <DecideReport appointmentId={r.appointmentId} canDecide={canDecide} />
                </>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

async function QualityTab() {
  const rows = await callQuality(30);
  if (rows.length === 0) {
    return (
      <p className="border border-dashed border-border-muted p-8 text-center font-mono text-xs uppercase tracking-[0.04em] text-faint">
        Nicio teleconsultație încheiată în ultimele 30 de zile.
      </p>
    );
  }
  const heads = ["Cabinet", "Total", "Ținute", "Durata medie", "Cu reconectări", "Legături pierdute", "Tehnic", "Medic absent", "Pacient absent", "Semnalări"];
  return (
    <div className="grid min-h-0 flex-1 content-start gap-2">
      <p className="text-sm text-muted-foreground">Ultimele 30 de zile. Doar durate și numărători, fără conținutul apelurilor.</p>
      <div className="min-h-0 overflow-auto border border-border-muted" data-doc="calitate-apeluri">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 bg-card shadow-[inset_0_-1px_0_var(--color-border-muted)]">
            <tr className="text-left">
              {heads.map((h) => (
                <th key={h} scope="col" className="p-3 font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((q) => (
              <tr key={q.practiceId} className="border-t border-border-muted">
                <td className="p-3">{q.practiceName}</td>
                <td className="p-3 font-mono tabular-nums">{q.total}</td>
                <td className="p-3 font-mono tabular-nums">{q.held}</td>
                <td className="p-3 font-mono tabular-nums">{q.avgMinutes === null ? "—" : `${q.avgMinutes} min`}</td>
                <td className="p-3 font-mono tabular-nums">{q.withIncidents}</td>
                <td className="p-3 font-mono tabular-nums">{q.connectionLost}</td>
                <td className="p-3 font-mono tabular-nums">{q.technical}</td>
                <td className="p-3 font-mono tabular-nums">{q.doctorAbsent}</td>
                <td className="p-3 font-mono tabular-nums">{q.patientAbsent}</td>
                <td className="p-3 font-mono tabular-nums">{q.reports}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
