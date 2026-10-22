// Create NeuralMed's plans in a Stripe SANDBOX and print the env lines.
//
//   npx tsx scripts/stripe/seed-sandbox.ts
//
// Reads STRIPE_SECRET_KEY from the environment or .env.local. Refuses any key
// that is not a test key: live products and prices are created by hand, once
// the Stripe account is activated (docs/plans/stripe-onboarding.md).
//
// Idempotent: every price carries a lookup_key (neuralmed_<tier>[_seat]), so
// a second run finds what the first created and only prints it. It also makes
// sure a Billing customer portal configuration exists, which the
// "Gestionează abonamentul" button needs.
//
// Amounts: base prices are the plans in src/features/billing/server/stripe.ts
// (TIER_CONFIG). Seat prices are the PRD placeholders (+€99/+€199/+€299 per
// additional physician, docs/prd.md FR-031) until final amounts are decided.

import { existsSync } from "node:fs";

import Stripe from "stripe";

const PLANS = [
  { tier: "starter", label: "Starter", baseEur: 149, seatEur: 99 },
  { tier: "professional", label: "Professional", baseEur: 349, seatEur: 199 },
  { tier: "premium", label: "Premium", baseEur: 599, seatEur: 299 },
] as const;

function loadKey(): string {
  if (!process.env.STRIPE_SECRET_KEY && existsSync(".env.local")) {
    process.loadEnvFile(".env.local");
  }
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  if (!/^(sk|rk)_test_/.test(key)) {
    console.error(
      "STRIPE_SECRET_KEY must be a sandbox key (sk_test_… or rk_test_…). Refusing to run.",
    );
    process.exit(1);
  }
  return key;
}

async function ensurePrice(
  stripe: Stripe,
  lookupKey: string,
  productName: string,
  amountEur: number,
): Promise<string> {
  const found = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
  if (found.data[0]) return found.data[0].id;
  const price = await stripe.prices.create({
    lookup_key: lookupKey,
    currency: "eur",
    unit_amount: amountEur * 100,
    recurring: { interval: "month" },
    tax_behavior: "exclusive",
    product_data: { name: productName },
  });
  return price.id;
}

async function ensurePortal(stripe: Stripe): Promise<void> {
  const existing = await stripe.billingPortal.configurations.list({ is_default: true, limit: 1 });
  if (existing.data[0]) return;
  await stripe.billingPortal.configurations.create({
    business_profile: { headline: "NeuralMed — abonamentul cabinetului" },
    features: {
      customer_update: { enabled: true, allowed_updates: ["email", "address", "tax_id"] },
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end" },
    },
  });
}

async function main() {
  const stripe = new Stripe(loadKey());
  const lines: string[] = [];
  for (const plan of PLANS) {
    const base = await ensurePrice(
      stripe,
      `neuralmed_${plan.tier}`,
      `NeuralMed ${plan.label}`,
      plan.baseEur,
    );
    const seat = await ensurePrice(
      stripe,
      `neuralmed_${plan.tier}_seat`,
      `NeuralMed ${plan.label} — medic suplimentar`,
      plan.seatEur,
    );
    const env = plan.tier.toUpperCase();
    lines.push(`STRIPE_PRICE_${env}=${base}`, `STRIPE_PRICE_${env}_SEAT=${seat}`);
  }
  await ensurePortal(stripe);
  console.log("# Paste into .env.local:");
  console.log(lines.join("\n"));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
