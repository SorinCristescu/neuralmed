import { requirePlatformCap } from "@/lib/auth/platform-context";
import { listOpenAnomalies, listSourceStatus } from "@/features/medicines/server/anomalies";
import { AnomalyRow } from "@/components/features/medicines/AnomalyQueue";
import { NMTabs, NMTabsContent, NMTabsList, NMTabsTrigger } from "@/components/nm/tabs";

export const metadata = { title: "Baze de date" };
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

export default async function PlatformDatabasesPage() {
  await requirePlatformCap("databases");
  const [status, anomalies] = await Promise.all([listSourceStatus(), listOpenAnomalies()]);

  return (
    <main className="flex flex-1 flex-col overflow-y-auto">
      <div className="flex flex-col gap-4 p-8">
        <NMTabs defaultValue="medicamente">
          <NMTabsList>
            <NMTabsTrigger value="formulare">Formulare</NMTabsTrigger>
            <NMTabsTrigger value="lab">Lab</NMTabsTrigger>
            <NMTabsTrigger value="medicamente">Medicamente</NMTabsTrigger>
          </NMTabsList>

          <NMTabsContent value="formulare">
            <p className="p-8 text-center font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
              Formulare implicite — în curând.
            </p>
          </NMTabsContent>
          <NMTabsContent value="lab">
            <p className="p-8 text-center font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
              Catalog analize — în curând.
            </p>
          </NMTabsContent>

          <NMTabsContent value="medicamente" className="flex flex-col gap-8">
            <section className="grid gap-3">
              <h2 className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
                Surse
              </h2>
              <ul className="grid gap-2">
                {status.map((s) => (
                  <li key={s.source} className="flex flex-wrap items-baseline justify-between gap-2 border bg-card p-3">
                    <span className="text-sm font-medium">{SOURCE_LABEL[s.source] ?? s.source}</span>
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
            </section>

            <section className="grid gap-3">
              <h2 className="font-mono text-sm uppercase tracking-[0.04em] text-muted-foreground">
                Anomalii de sincronizare ({anomalies.length})
              </h2>
              {anomalies.length === 0 ? (
                <p className="text-sm text-muted-foreground">Nicio anomalie deschisă.</p>
              ) : (
                <ul className="grid gap-3">
                  {anomalies.map((a) => (
                    <AnomalyRow key={a.id} anomaly={a} canResolve />
                  ))}
                </ul>
              )}
            </section>
          </NMTabsContent>
        </NMTabs>
      </div>
    </main>
  );
}
