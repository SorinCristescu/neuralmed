import Link from "next/link";

import { TeleconsultSpecialtiesTable } from "@/components/features/telemedicine/TeleconsultSpecialtiesTable";
import { listTelemedicineCabinets } from "@/features/telemedicine/server/cabinets";
import { listTeleconsultSpecialties } from "@/features/telemedicine/server/specialties";
import { requirePlatformCap } from "@/lib/auth/platform-context";
import { cn } from "@/lib/utils";

export const metadata = { title: "Teleconsultații" };

// Platformă › Teleconsultații (#250, docs/plans/telemedicina.md): the cabinets
// that turned Telemedicina on (their admin does it alone, Q-A1) and the
// specialties of HG 1133/2022 with the Platform's switches. Semnalările,
// calitatea and, in Faza B, plățile arrive with their tickets.

const TABS = [
  { key: "cabinete", label: "Cabinete" },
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
  const tab: Tab = rawTab === "specialitati" ? "specialitati" : "cabinete";

  return (
    <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex min-h-0 flex-1 flex-col gap-4 p-8">
        <header className="grid shrink-0 gap-1">
          <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">Teleconsultații</h1>
          <p className="text-sm text-muted-foreground">
            Cabinetele care au pornit telemedicina și specialitățile din HG 1133/2022 în care se pot oferi
            Teleconsultații.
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
        {tab === "cabinete" ? <CabinetsTab /> : <SpecialtiesTab canEdit={ctx.isSuperAdmin} />}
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
