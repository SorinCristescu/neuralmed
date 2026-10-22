"use client";

import * as React from "react";
import { ArrowLeft } from "lucide-react";
import { loadStripe, type Appearance } from "@stripe/stripe-js";
import {
  CheckoutElementsProvider,
  PaymentElement,
  useCheckoutElements,
} from "@stripe/react-stripe-js/checkout";

import { useTheme } from "@/components/theme-provider";
import { NMButton } from "@/components/nm/button";
import { NMLabel } from "@/components/nm/input";
import { startOnboardingCheckout } from "@/features/billing/server/actions";
import { cn } from "@/lib/utils";

// Onboarding's last step, "Abonament și plată" (docs/plans/stripe-onboarding.md).
// The admin picks a plan; an embedded Stripe Checkout Session (Payment
// Element) collects the card; "Creează cabinetul" confirms it. Stripe starts
// the subscription with the free trial and redirects back to /onboarding,
// where the page activates the practice. Nothing is charged today.

export type BillingStepTier = {
  tier: string;
  label: string;
  monthlyEur: number;
  summary: string;
};

const TRIAL_DAYS = 7; // mirrors ONBOARDING_TRIAL_DAYS (server)

const publishableKey = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? "";
// Loaded once per page; Stripe.js must come from js.stripe.com (PCI). The
// card form speaks Romanian, like the rest of the wizard.
const stripePromise = publishableKey ? loadStripe(publishableKey, { locale: "ro" }) : null;

// Stripe's iframe can't read our CSS variables: the DS tokens are restated
// here (src/app/globals.css) — zero radius, ink borders, indigo primary,
// Geist Mono fields, #005FCC focus ring.
function appearanceFor(theme: "light" | "dark"): Appearance {
  const dark = theme === "dark";
  const ink = dark ? "#3d3b3b" : "#202020";
  return {
    theme: dark ? "night" : "stripe",
    variables: {
      colorPrimary: "#4a6af6",
      colorBackground: dark ? "#202020" : "#ffffff",
      colorText: dark ? "#ffffff" : "#000000",
      colorTextSecondary: dark ? "#9e9e9e" : "#616060",
      colorTextPlaceholder: "#9e9e9e",
      colorDanger: "#e65800",
      fontFamily: '"Geist Mono", ui-monospace, monospace',
      fontSizeBase: "14px",
      borderRadius: "0px",
      spacingUnit: "4px",
      focusOutline: "1px solid #005fcc",
    },
    rules: {
      ".Input": { border: `1px solid ${ink}`, boxShadow: "none", letterSpacing: "0.04em" },
      ".Input:focus": { borderColor: "#4a6af6", boxShadow: "none" },
      ".Input--invalid": { borderColor: "#e65800", boxShadow: "none" },
      ".Label": {
        fontSize: "11px",
        fontWeight: "500",
        textTransform: "uppercase",
        letterSpacing: "0.04em",
      },
      ".Tab, .AccordionItem": { border: `1px solid ${ink}`, boxShadow: "none" },
      ".Tab--selected": { borderColor: "#4a6af6", boxShadow: "none" },
    },
  };
}

const FONTS = [
  { cssSrc: "https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400;500&display=swap" },
];

function NotConfigured() {
  return (
    // Environment notice (no Stripe keys here): kept out of screenshots.
    <p
      data-doc-hide=""
      className="border border-border-muted bg-warning/10 p-3 font-mono text-[11px] uppercase tracking-[0.04em] text-warning"
    >
      Plățile nu sunt încă configurate pentru acest mediu.
    </p>
  );
}

export function BillingStep({
  tiers,
  additionalSeats,
  configured,
  initialError,
  onBack,
}: {
  tiers: BillingStepTier[];
  additionalSeats: number;
  configured: boolean;
  // Set when the return from Stripe could not confirm the card.
  initialError: string | null;
  onBack: () => void;
}) {
  const { theme } = useTheme();
  const [tier, setTier] = React.useState<string | null>(null);
  const [clientSecret, setClientSecret] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(initialError);
  const ready = configured && stripePromise !== null;

  async function choose(next: string) {
    // Same plan again only retries a form that failed to load.
    if (loading || (next === tier && clientSecret)) return;
    setTier(next);
    setClientSecret(null);
    setError(null);
    setLoading(true);
    try {
      const res = await startOnboardingCheckout({ tier: next });
      if (res.ok) setClientSecret(res.clientSecret);
      else setError(res.error);
    } catch {
      setError("Formularul de plată nu a putut fi pregătit.");
    } finally {
      setLoading(false);
    }
  }

  const selected = tiers.find((t) => t.tier === tier) ?? null;

  return (
    <div className="grid max-w-3xl gap-8">
      <section className="grid gap-3">
        <NMLabel>Alegeți planul</NMLabel>
        <p className="text-sm text-muted-foreground">
          Primele {TRIAL_DAYS} zile sunt gratuite, pe orice plan. Cardul este
          necesar pentru a crea cabinetul; azi nu plătiți nimic.
        </p>
        {!ready && <NotConfigured />}
        <div role="radiogroup" aria-label="Planul abonamentului" className="grid gap-3 md:grid-cols-3">
          {tiers.map((t) => {
            const active = t.tier === tier;
            return (
              <button
                key={t.tier}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={!ready || loading}
                onClick={() => void choose(t.tier)}
                className={cn(
                  "grid gap-1 border bg-card p-6 text-left transition-colors duration-150 ease-out outline-none focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring disabled:cursor-default",
                  active ? "border-primary" : "border-border-muted hover:border-border",
                )}
              >
                <span
                  className={cn(
                    "font-mono text-[11px] uppercase tracking-[0.04em]",
                    active ? "text-primary" : "text-faint",
                  )}
                >
                  {t.label}
                </span>
                <span className="text-2xl font-bold tabular-nums">
                  €{t.monthlyEur}
                  <span className="text-sm font-normal text-muted-foreground">/lună</span>
                </span>
                <span className="text-xs text-muted-foreground">{t.summary}</span>
              </button>
            );
          })}
        </div>
        <p className="font-mono text-xs text-faint">
          Planul include locul medicului titular
          {additionalSeats > 0
            ? `; se adaugă ${additionalSeats} ${additionalSeats === 1 ? "loc suplimentar" : "locuri suplimentare"} pentru medicii din echipă.`
            : "; fiecare medic care se alătură ulterior adaugă un loc."}
        </p>
      </section>

      {selected && (
        <section className="grid gap-3 border-t border-border-muted pt-6">
          <NMLabel>Cardul cabinetului</NMLabel>
          {loading && (
            <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
              Se pregătește formularul…
            </p>
          )}
          {clientSecret && stripePromise && (
            <CheckoutElementsProvider
              key={`${clientSecret}:${theme}`}
              stripe={stripePromise}
              options={{
                clientSecret,
                elementsOptions: { appearance: appearanceFor(theme), fonts: FONTS },
              }}
            >
              <PaymentForm planLabel={selected.label} onError={setError} onBack={onBack} />
            </CheckoutElementsProvider>
          )}
        </section>
      )}

      {error && (
        <p role="alert" className="border border-destructive bg-danger-soft p-3 text-sm text-foreground">
          {error}
        </p>
      )}

      {!clientSecret && (
        <div className="border-t border-border-muted pt-4">
          <BackButton onBack={onBack} />
        </div>
      )}
    </div>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <NMButton type="button" variant="ghost" size="sm" onClick={onBack}>
      <ArrowLeft aria-hidden /> Înapoi
    </NMButton>
  );
}

const dateFmt = new Intl.DateTimeFormat("ro-RO", { day: "numeric", month: "long", year: "numeric" });

function PaymentForm({
  planLabel,
  onError,
  onBack,
}: {
  planLabel: string;
  onError: (message: string | null) => void;
  onBack: () => void;
}) {
  const state = useCheckoutElements();
  const [submitting, setSubmitting] = React.useState(false);

  if (state.type === "loading") {
    return (
      <p className="font-mono text-xs uppercase tracking-[0.04em] text-muted-foreground">
        Se încarcă formularul…
      </p>
    );
  }
  if (state.type === "error") {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error.message}
      </p>
    );
  }

  const { checkout } = state;
  const recurring = checkout.recurring;
  const firstCharge = recurring?.trial
    ? dateFmt.format(new Date(recurring.trial.trialEnd * 1000))
    : null;
  const amount = recurring?.dueNext.total.amount ?? null;

  async function confirm() {
    if (submitting || !checkout.canConfirm) return;
    setSubmitting(true);
    onError(null);
    // Success redirects to /onboarding?session_id=…, where the page
    // activates the cabinet; only errors come back here.
    const result = await checkout.confirm();
    if (result.type === "error") {
      onError(result.error.message);
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-4">
      <PaymentElement options={{ layout: "tabs" }} />
      <p className="text-xs text-muted-foreground">
        Plan {planLabel}. Azi nu plătiți nimic.{" "}
        {firstCharge && amount
          ? `Pe ${firstCharge}, la finalul celor ${TRIAL_DAYS} zile gratuite, cardul va fi debitat cu ${amount}, apoi lunar, până la anulare.`
          : `La finalul celor ${TRIAL_DAYS} zile gratuite, cardul va fi debitat lunar cu prețul planului, până la anulare.`}{" "}
        Puteți anula oricând înainte, din Profil → Contul meu → Gestionează
        abonamentul. Apăsând butonul de mai jos, sunteți de acord ca NeuralMed
        să debiteze cardul în aceste condiții.
      </p>
      <div className="flex flex-wrap items-center gap-3 border-t border-border-muted pt-4">
        <BackButton onBack={onBack} />
        <NMButton type="button" disabled={submitting || !checkout.canConfirm} onClick={() => void confirm()}>
          {submitting ? "Se verifică cardul…" : "Creează cabinetul"}
        </NMButton>
      </div>
    </div>
  );
}
