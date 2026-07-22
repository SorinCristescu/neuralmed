"use client";

import * as React from "react";

import {
  createGrant,
  linkPractice,
  removeGrant,
  type PortabilityView,
} from "@/features/portability/server/actions";
import { NMButton } from "@/components/nm/button";
import { NMInput, NMLabel } from "@/components/nm/input";
import { notify } from "@/lib/toast";

// Portal portability manager (W6 — TASK-120): link additional practices
// (CNP-verified) and control per-practice sharing grants. Consent copy is
// granular and names the recipient — the patient always sees exactly who
// can read what, and revocation is one click.

export function PortabilityCard({ view }: { view: PortabilityView }) {
  const [cnp, setCnp] = React.useState("");
  const [grantor, setGrantor] = React.useState("");
  const [grantee, setGrantee] = React.useState("");
  const [busy, setBusy] = React.useState(false);

  const name = (id: string) => view.practiceNames[id] ?? "Cabinet";
  const liveGrants = view.grants.filter((g) => !g.revoked);

  async function run(fn: () => Promise<{ ok: boolean; message?: string }>) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await fn();
      if (!result.ok) return void notify.error(result.message ?? "Eroare.");
      notify.success("Salvat. Reîncărcați pagina pentru actualizare.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="grid gap-4 border border-border-muted bg-card p-6">
      <div className="grid gap-1">
        <h2 className="font-mono text-xs font-medium uppercase tracking-[0.04em] text-muted-foreground">
          Istoricul meu — cabinete conectate
        </h2>
        <p className="text-sm text-muted-foreground">
          Contul dumneavoastră poate reuni dosarele de la mai multe cabinete.
          Un cabinet vede rezumatele de la altul DOAR dacă acordați explicit
          acces — și puteți revoca oricând.
        </p>
      </div>

      <ul className="grid gap-1">
        {view.practices.map((p) => (
          <li key={p.practiceId} className="text-sm">
            {p.name}
          </li>
        ))}
      </ul>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          run(() => linkPractice({ cnp }));
        }}
        className="flex items-end gap-2"
      >
        <div className="grid flex-1 gap-1">
          <NMLabel htmlFor="link-cnp">
            Conectați alt cabinet (verificare prin CNP)
          </NMLabel>
          <NMInput
            id="link-cnp"
            value={cnp}
            onChange={(e) => setCnp(e.target.value.replace(/\D/g, "").slice(0, 13))}
            placeholder="CNP (13 cifre)"
            inputMode="numeric"
            autoComplete="off"
          />
        </div>
        <NMButton type="submit" disabled={busy || cnp.length !== 13}>
          Conectează
        </NMButton>
      </form>

      {view.practices.length >= 2 && (
        <div className="grid gap-2">
          <p className="text-sm text-foreground">Acorduri de acces</p>
          {liveGrants.length === 0 ? (
            <p className="text-sm text-faint">
              Niciun acord activ — niciun cabinet nu vede istoricul de la altul.
            </p>
          ) : (
            <ul className="grid gap-1">
              {liveGrants.map((g) => (
                <li key={g.id} className="flex items-center justify-between text-sm">
                  <span>
                    {name(g.granteePracticeId)} poate citi rezumatele de la{" "}
                    {name(g.grantorPracticeId)}
                  </span>
                  <NMButton
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => run(() => removeGrant({ grantId: g.id }))}
                  >
                    Revocă
                  </NMButton>
                </li>
              ))}
            </ul>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() =>
                createGrant({ grantorPracticeId: grantor, granteePracticeId: grantee }),
              );
            }}
            className="flex flex-wrap items-end gap-2"
          >
            <div className="grid gap-1">
              <NMLabel htmlFor="grant-grantee">Cabinetul care primește acces</NMLabel>
              <select
                id="grant-grantee"
                value={grantee}
                onChange={(e) => setGrantee(e.target.value)}
                className="h-9 border border-border bg-background px-2 text-sm"
              >
                <option value="">alegeți…</option>
                {view.practices.map((p) => (
                  <option key={p.practiceId} value={p.practiceId}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1">
              <NMLabel htmlFor="grant-grantor">…la rezumatele de la</NMLabel>
              <select
                id="grant-grantor"
                value={grantor}
                onChange={(e) => setGrantor(e.target.value)}
                className="h-9 border border-border bg-background px-2 text-sm"
              >
                <option value="">alegeți…</option>
                {view.practices.map((p) => (
                  <option key={p.practiceId} value={p.practiceId}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
            <NMButton
              type="submit"
              disabled={busy || !grantor || !grantee || grantor === grantee}
            >
              Acordă acces
            </NMButton>
          </form>
        </div>
      )}
    </section>
  );
}
