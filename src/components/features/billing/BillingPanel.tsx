"use client";

import * as React from "react";

import {
  startCheckout,
  openBillingPortal,
  type BillingSnapshot,
} from "@/features/billing/server/actions";
import { NMButton } from "@/components/nm/button";
import { Hint } from "@/components/ui/hint";
import { notify } from "@/lib/toast";

// Billing settings (TASK-064, PRD §10). Shows the current tier, the three
// plans with a checkout button each, and (once subscribed) the Stripe
// Customer Portal link for card/invoice self-service. Gated to admins at the
// server action; this only renders when a snapshot was returned.
// Monthly / annual switch: annual = 2 months free, offered (and selected by
// default) only once the annual Stripe prices exist.

type Interval = "month" | "year";

const eur = (n: number) => `€${n.toLocaleString("ro-RO")}`;

export function BillingPanel({ snapshot }: { snapshot: BillingSnapshot }) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const annualOffered = snapshot.tiers.some((t) => t.annualAvailable);
  const [interval, setPeriod] = React.useState<Interval>(annualOffered ? "year" : "month");

  const checkout = (tier: string) => {
    setBusy(tier);
    void startCheckout({ tier, interval })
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
          <NMButton
            variant="ghost"
            size="sm"
            disabled={busy !== null}
            onClick={portal}
            hint="Deschide portalul de plăți: card, facturi și anularea abonamentului"
          >
            Gestionează abonamentul
          </NMButton>
        )}
      </div>

      {annualOffered && (
        <div role="group" aria-label="Perioada de facturare" className="flex w-fit border border-border-muted">
          {(["year", "month"] as const).map((value) => (
            <Hint
                key={value}
                text={value === "year" ? "Prețurile pe an; plătiți 10 luni din 12" : "Prețurile pe lună"}
              >
              <button
                type="button"
                aria-pressed={interval === value}
                onClick={() => setPeriod(value)}
                className={`min-h-10 cursor-pointer px-4 font-mono text-xs uppercase tracking-[0.04em] ${
                  interval === value ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-surface-deep"
                }`}
              >
                {value === "year" ? "Anual · 2 luni gratuite" : "Lunar"}
              </button>
            </Hint>
          ))}
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        {snapshot.tiers.map((t) => {
          const current = t.tier === snapshot.currentTier;
          const yearly = interval === "year";
          const unavailable = yearly && !t.annualAvailable;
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
                  {yearly ? eur(t.annualEur) : eur(t.monthlyEur)}
                  <span className="text-sm font-normal text-muted-foreground">
                    {yearly ? "/an" : "/lună"}
                  </span>
                </span>
                {yearly && (
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {eur(Math.round(t.annualEur / 12))}/lună · în loc de {eur(t.monthlyEur * 12)}/an
                  </span>
                )}
                {t.trialDays > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {t.trialDays} zile gratuite
                  </span>
                )}
              </div>
              <NMButton
                size="sm"
                variant={current ? "ghost" : "primary"}
                disabled={busy !== null || !snapshot.configured || current || unavailable}
                onClick={() => checkout(t.tier)}
                hint="Continuați la plată, pe pagina securizată a procesatorului"
                disabledHint={
                  current
                    ? "Acesta e planul cabinetului acum"
                    : unavailable
                      ? "Planul acesta nu are variantă anuală"
                      : !snapshot.configured
                        ? "Plățile nu sunt încă active pentru acest cabinet"
                        : "Se redirecționează…"
                }
              >
                {current
                  ? "Plan curent"
                  : unavailable
                    ? "Anual indisponibil"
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
