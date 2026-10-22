"use client";

import * as React from "react";

import {
  startCheckout,
  openBillingPortal,
  type BillingSnapshot,
} from "@/features/billing/server/actions";
import { NMButton } from "@/components/nm/button";
import { notify } from "@/lib/toast";

// Billing settings (TASK-064, PRD §10). Shows the current tier, the three
// plans with a checkout button each, and (once subscribed) the Stripe
// Customer Portal link for card/invoice self-service. Gated to admins at the
// server action; this only renders when a snapshot was returned.

export function BillingPanel({ snapshot }: { snapshot: BillingSnapshot }) {
  const [busy, setBusy] = React.useState<string | null>(null);

  const checkout = (tier: string) => {
    setBusy(tier);
    void startCheckout({ tier })
      .then((res) => {
        if (res.ok) window.location.href = res.url;
        else {
          notify.error(res.error);
          setBusy(null);
        }
      })
      .catch(() => {
        notify.error("Sesiunea de plată nu a putut fi creată.");
        setBusy(null);
      });
  };

  const portal = () => {
    setBusy("portal");
    void openBillingPortal()
      .then((res) => {
        if (res.ok) window.location.href = res.url;
        else {
          notify.error(res.error);
          setBusy(null);
        }
      })
      .catch(() => {
        notify.error("Portalul nu a putut fi deschis.");
        setBusy(null);
      });
  };

  return (
    <div className="grid gap-6">
      {!snapshot.configured && (
        // Environment notice (no Stripe keys here, e.g. local or demo): kept
        // out of Documentație screenshots.
        <p
          data-doc-hide=""
          className="border border-border-muted bg-warning/10 p-3 font-mono text-[11px] uppercase tracking-[0.04em] text-warning"
        >
          Plățile nu sunt încă configurate pentru acest mediu.
        </p>
      )}

      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          Plan curent:{" "}
          <span className="font-medium text-foreground">
            {snapshot.currentTier}
          </span>
          {snapshot.additionalSeats > 0 && (
            <span className="text-faint">
              {" "}
              · {snapshot.additionalSeats}{" "}
              {snapshot.additionalSeats === 1
                ? "medic suplimentar"
                : "medici suplimentari"}
            </span>
          )}
        </p>
        {snapshot.hasSubscription && (
          <NMButton variant="ghost" size="sm" disabled={busy !== null} onClick={portal}>
            Gestionează abonamentul
          </NMButton>
        )}
      </div>

      {snapshot.hasSubscription && (
        <p className="font-mono text-xs text-faint">
          Pentru schimbarea planului, contactați echipa NeuralMed.
        </p>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        {snapshot.tiers.map((t) => {
          const current = t.tier === snapshot.currentTier;
          return (
            <div
              key={t.tier}
              className={`grid gap-3 border p-6 ${
                current ? "border-primary" : "border-border-muted"
              }`}
            >
              <div className="grid gap-1">
                <span className="font-mono text-[11px] uppercase tracking-[0.04em] text-faint">
                  {t.label}
                </span>
                <span className="text-2xl font-bold tabular-nums">
                  €{t.monthlyEur}
                  <span className="text-sm font-normal text-muted-foreground">
                    /lună
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">{t.summary}</span>
              </div>
              <NMButton
                size="sm"
                variant={current ? "ghost" : "primary"}
                disabled={busy !== null || !snapshot.configured || current || snapshot.hasSubscription}
                onClick={() => checkout(t.tier)}
              >
                {current
                  ? "Plan curent"
                  : busy === t.tier
                    ? "Se redirecționează…"
                    : "Alege planul"}
              </NMButton>
            </div>
          );
        })}
      </div>
    </div>
  );
}
