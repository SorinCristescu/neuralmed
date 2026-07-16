import {
  listOpenAnomalies,
  listSourceStatus,
} from "@/features/medicines/server/anomalies";
import { getPracticeContext } from "@/lib/auth/context";
import { AnomalyRow } from "@/components/features/medicines/AnomalyQueue";

// Medicines reference-data admin (brief §5.2/§5.3): per-source sync status
// (the staleness answer — "nothing happened" vs "nothing ran") + the open
// anomaly queue. Status is visible to any practice member (§2.6 stale-is-
// visible); RESOLVING anomalies is platform-operator only (M2a: the
// /platform/databases plane), never available from this practice-scoped page.

export const metadata = { title: "Medicație — nomenclator" };
export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = {
  anmdmr: "Nomenclator ANMDMR",
  canamed: "Prețuri CANAMED",
  cnas: "Subliste CNAS",
};

const OUTCOME_LABEL: Record<string, string> = {
  applied: "aplicat",
  unchanged: "fără schimbări",
  escalated: "escaladat",
  failed: "eșuat",
  source_unavailable: "sursă indisponibilă",
};

export default async function Page() {
  await getPracticeContext();
  const [status, anomalies] = await Promise.all([
    listSourceStatus(),
    listOpenAnomalies(),
  ]);
  // Resolving anomalies is platform-operator only (see AnomalyQueue) — this
  // practice-scoped page never offers it.
  const operator = false;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-8 p-8">
      <section className="grid gap-3">
        <h1 className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Baza de date de medicamente
        </h1>
        <ul className="grid gap-2">
          {status.map((s) => (
            <li
              key={s.source}
              className="flex flex-wrap items-baseline justify-between gap-2 border bg-card p-3"
            >
              <span className="text-sm font-medium">
                {SOURCE_LABEL[s.source] ?? s.source}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                {s.lastSuccessAt
                  ? `sincronizat ${new Date(s.lastSuccessAt).toLocaleDateString("ro-RO")}`
                  : "nesincronizat"}
                {s.lastOutcome && s.lastOutcome !== "applied" && s.lastOutcome !== "unchanged"
                  ? ` · ultima rulare: ${OUTCOME_LABEL[s.lastOutcome] ?? s.lastOutcome}`
                  : ""}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Sursă: ANMDMR, Ministerul Sănătății (CANAMED), CNAS — date publice de
          referință. Platforma nu verifică interacțiuni între medicamente.
        </p>
      </section>

      <section className="grid gap-3">
        <h2 className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
          Anomalii de sincronizare ({anomalies.length})
        </h2>
        {anomalies.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Nicio anomalie deschisă.
          </p>
        ) : (
          <ul className="grid gap-3">
            {anomalies.map((a) => (
              <AnomalyRow key={a.id} anomaly={a} canResolve={operator} />
            ))}
          </ul>
        )}
        {!operator && anomalies.length > 0 ? (
          <p className="text-xs text-muted-foreground">
            Rezolvarea anomaliilor este disponibilă doar operatorului platformei.
          </p>
        ) : null}
      </section>
    </main>
  );
}
