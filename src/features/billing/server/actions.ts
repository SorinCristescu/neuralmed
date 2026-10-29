"use server";

import { headers } from "next/headers";

import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import {
  additionalPhysicianSeats,
  createCheckoutSession,
  createPortalSession,
  INTERVALS,
  isBillingConfigured,
  isIntervalAvailable,
  TIER_CONFIG,
  TIER_ORDER,
  type Interval,
  type Tier,
} from "@/features/billing/server/stripe";
import { db1 } from "@/lib/db/tier1/client";
import { practices } from "@/lib/db/tier1/schema";
import { eq } from "drizzle-orm";

// Billing request-path wrappers (TASK-064). Admin-only (billing is a
// management surface — canManage / is_admin). Checkout and portal return a
// Stripe URL the client redirects to; the origin is resolved from the
// request headers (public URL of this deployment).

const TIER_SET = new Set<Tier>(TIER_ORDER);
const INTERVAL_SET = new Set<Interval>(INTERVALS);

async function origin(): Promise<string> {
  const h = await headers();
  const envUrl = process.env.APP_URL ?? process.env.NEXT_PUBLIC_APP_URL;
  if (envUrl) return envUrl;
  const host = h.get("x-forwarded-host") ?? h.get("host");
  const proto = h.get("x-forwarded-proto") ?? "https";
  return host ? `${proto}://${host}` : "http://localhost:3000";
}

export type BillingSnapshot = {
  configured: boolean;
  currentTier: string;
  hasSubscription: boolean;
  additionalSeats: number;
  tiers: {
    tier: Tier;
    label: string;
    monthlyEur: number;
    annualEur: number;
    annualAvailable: boolean; // the annual Stripe price exists
    trialDays: number;
  }[];
};

export async function getBillingSnapshot(): Promise<BillingSnapshot | null> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return null;
  const [practice] = await db1
    .select({
      tier: practices.subscriptionTier,
      sub: practices.stripeSubscriptionId,
    })
    .from(practices)
    .where(eq(practices.id, ctx.practiceId))
    .limit(1);
  return {
    configured: isBillingConfigured(),
    currentTier: practice?.tier ?? "starter",
    hasSubscription: Boolean(practice?.sub),
    additionalSeats: await additionalPhysicianSeats(ctx.practiceId),
    tiers: TIER_ORDER.map((tier) => ({
      tier,
      label: TIER_CONFIG[tier].label,
      monthlyEur: TIER_CONFIG[tier].monthlyEur,
      annualEur: TIER_CONFIG[tier].annualEur,
      annualAvailable: isIntervalAvailable(tier, "year"),
      trialDays: TIER_CONFIG[tier].trialDays,
    })),
  };
}

export async function startCheckout(input: {
  tier: string;
  interval?: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return { ok: false, error: "Doar administratorul poate gestiona abonamentul." };
  if (!TIER_SET.has(input.tier as Tier)) return { ok: false, error: "Plan invalid." };
  const interval = (input.interval ?? "month") as Interval;
  if (!INTERVAL_SET.has(interval)) return { ok: false, error: "Perioadă de facturare invalidă." };
  if (interval === "year" && !isIntervalAvailable(input.tier as Tier, "year")) {
    return { ok: false, error: "Plata anuală nu este încă disponibilă pentru acest plan." };
  }

  try {
    const result = await createCheckoutSession({
      practiceId: ctx.practiceId,
      tier: input.tier as Tier,
      interval,
      origin: await origin(),
    });
    if (!result.ok) {
      return {
        ok: false,
        error:
          result.reason === "not_configured"
            ? "Plățile nu sunt încă configurate."
            : "Sesiunea de plată nu a putut fi creată.",
      };
    }
    return { ok: true, url: result.url };
  } catch (err) {
    console.error("[billing] checkout failed:", err instanceof Error ? err.message : err);
    return { ok: false, error: "Sesiunea de plată nu a putut fi creată." };
  }
}

export async function openBillingPortal(): Promise<
  { ok: true; url: string } | { ok: false; error: string }
> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return { ok: false, error: "Doar administratorul poate gestiona abonamentul." };
  try {
    const result = await createPortalSession({
      practiceId: ctx.practiceId,
      origin: await origin(),
    });
    if (!result.ok) {
      return {
        ok: false,
        error:
          result.reason === "no_customer"
            ? "Nu există încă un abonament de gestionat."
            : "Plățile nu sunt încă configurate.",
      };
    }
    return { ok: true, url: result.url };
  } catch (err) {
    console.error("[billing] portal failed:", err instanceof Error ? err.message : err);
    return { ok: false, error: "Portalul de facturare nu a putut fi deschis." };
  }
}
