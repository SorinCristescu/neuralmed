import Link from "next/link";

import { ReportBreadcrumbTrail } from "@/components/features/nav/breadcrumb-tabs";
import { requirePlatformCap } from "@/lib/auth/platform-context";
import { listOpenAnomalies } from "@/features/medicines/server/anomalies";
import { AnomalyRow } from "@/components/features/medicines/AnomalyQueue";

export const metadata = { title: "Anomalii de sincronizare" };
export const dynamic = "force-dynamic";

// Per-kind guidance: what the anomaly means and how to resolve it. Resolution
// is either "aplică" (apply the staged snapshot — accept the change) or
// "respinge" (reject — discard the batch).
const KIND_HELP: { kind: string; label: string; help: string }[] = [
  {
    kind: "status_change",
    label: "Schimbare de status",
    help: "Un medicament a trecut la suspendat/retras. Verificați la ANMDMR că schimbarea e reală, apoi aplicați. Dacă pare o eroare de parsare, respingeți.",
  },
  {
    kind: "withdrawn_active_medicine",
    label: "Medicament retras dar prescris",
    help: "Un medicament prescris recent a dispărut din nomenclator. Confirmați retragerea la ANMDMR înainte de a aplica — altfel respingeți.",
  },
  {
    kind: "mass_change",
    label: "Schimbare masivă",
    help: "Prea multe rânduri s-au schimbat într-o rulare — de obicei o eroare de format/parsare. Inspectați fișierul sursă; aplicați doar dacă schimbarea e legitimă.",
  },
  {
    kind: "row_count_drop",
    label: "Scădere număr rânduri",
    help: "Fișierul are semnificativ mai puține rânduri decât ultima dată — posibil o descărcare trunchiată. Re-sincronizați; respingeți dacă rămâne trunchiat.",
  },
  {
    kind: "schema_drift",
    label: "Schimbare de structură",
    help: "Coloanele fișierului nu mai corespund configurației. Nu se rezolvă din interfață — necesită actualizarea headerelor în cod (sources.ts). Respingeți după ce configurația e corectată.",
  },
  {
    kind: "parse_error",
    label: "Eroare de parsare",
    help: "Fișierul nu a putut fi citit sau conține rânduri invalide (fără cod CIM). Nu se aplică; respingeți și re-sincronizați cu un fișier valid.",
  },
];

export default async function AnomaliesPage() {
  await requirePlatformCap("databases");
  const anomalies = await listOpenAnomalies();
  const presentKinds = new Set(anomalies.map((a) => a.kind));

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <ReportBreadcrumbTrail labels={["Anomalii de sincronizare"]} />
      <div className="flex flex-col gap-6 p-8">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h1 className="font-mono text-sm font-medium uppercase tracking-[0.04em]">
            Anomalii de sincronizare ({anomalies.length})
          </h1>
          <Link
            href="/platform/databases"
            className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            ← Înapoi la baze de date
          </Link>
        </div>

        <p className="max-w-2xl text-sm text-muted-foreground">
          O anomalie blocă aplicarea întregii sincronizări până la decizia unui
          operator. <strong>Aplică</strong> acceptă și scrie modificarea;{" "}
          <strong>respinge</strong> ignoră lotul. Regula: în caz de dubiu, nu
          aplicați.
        </p>

        {anomalies.length === 0 ? (
          <p className="text-sm text-muted-foreground">Nicio anomalie deschisă.</p>
        ) : (
          <>
            <section className="grid gap-2">
              {KIND_HELP.filter((k) => presentKinds.has(k.kind)).map((k) => (
                <div key={k.kind} className="border-l-2 border-amber-500 bg-card px-3 py-2">
                  <p className="text-sm font-medium">{k.label}</p>
                  <p className="text-xs text-muted-foreground">{k.help}</p>
                </div>
              ))}
            </section>

            <ul className="grid gap-3">
              {anomalies.map((a) => (
                <AnomalyRow key={a.id} anomaly={a} canResolve />
              ))}
            </ul>
          </>
        )}
      </div>
    </main>
  );
}
