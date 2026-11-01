"use client";

import * as React from "react";

import { getCurrentRcp, type RcpView } from "@/features/medicines/server/rcp";
import { Hint } from "@/components/ui/hint";

// RCP §4.5 display (brief §9.4): VERBATIM text, attributed (ANMDMR + version
// date + PDF link), physician-initiated only (this panel is opened on demand,
// NEVER auto-surfaced during prescribing, §9.4). The panel states plainly
// that the platform does NOT check interactions between medicines (§8.2/§9.4)
// — the honest boundary that prevents a false sense of safety.

// `fetchRcp` defaults to the members-only practice action; the platform
// Databases plane passes its superAdmin-gated variant. Same verbatim data.
type RcpFetch = (
  args: { cimCode: string },
) => Promise<{ ok: true; data: RcpView | null } | { ok: false }>;

export function RcpPanel({
  cimCode,
  drug,
  fetchRcp = getCurrentRcp,
}: {
  cimCode: string;
  drug: string;
  fetchRcp?: RcpFetch;
}) {
  const [state, setState] = React.useState<
    { status: "idle" } | { status: "loading" } | { status: "loaded"; rcp: RcpView | null }
  >({ status: "idle" });

  const load = () => {
    setState({ status: "loading" });
    void fetchRcp({ cimCode })
      .then((r) => setState({ status: "loaded", rcp: r.ok ? r.data : null }))
      .catch(() => setState({ status: "loaded", rcp: null }));
  };

  if (state.status === "idle") {
    return (
      <Hint text="Secțiunea despre interacțiuni din RCP; platforma nu verifică ea interacțiunile" align="start">
        <button
          type="button"
          className="text-sm underline underline-offset-2 hover:text-foreground"
          onClick={load}
        >
          Vezi informațiile oficiale (RCP §4.5) pentru {drug}
        </button>
      </Hint>
    );
  }
  if (state.status === "loading") {
    return <p className="text-sm text-muted-foreground">Se încarcă…</p>;
  }

  const rcp = state.rcp;
  return (
    <section className="grid gap-3 border border-border bg-card p-4">
      <p className="text-xs text-muted-foreground">
        Informații oficiale despre <strong>un singur medicament</strong>.
        Platforma <strong>nu verifică interacțiuni</strong> între medicamente.
      </p>

      {rcp === null ? (
        <p className="text-sm text-muted-foreground">
          Niciun document RCP disponibil pentru acest medicament.
        </p>
      ) : rcp.sliceOk && rcp.section45 ? (
        <>
          <h3 className="text-sm font-medium">
            Interacțiuni cu alte medicamente și alte forme de interacțiune (RCP §4.5)
          </h3>
          {/* Verbatim — pre preserves the official text exactly, no emphasis,
              no reformatting, no severity colouring (§9.4). */}
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap font-sans text-sm">
            {rcp.section45}
          </pre>
        </>
      ) : (
        <p className="text-sm">
          Secțiunea §4.5 nu a putut fi extrasă automat. Consultați documentul
          oficial complet.
        </p>
      )}

      {rcp && (
        <p className="text-xs text-muted-foreground">
          Sursă: ANMDMR · versiune {new Date(rcp.rcpVersion).toLocaleDateString("ro-RO")} ·{" "}
          <a
            href={rcp.rcpUrl}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2 hover:text-foreground"
          >
            document oficial (PDF)
          </a>
        </p>
      )}
    </section>
  );
}
