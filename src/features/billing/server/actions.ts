"use server";

import { headers } from "next/headers";

import { canManage } from "@/lib/auth/capabilities";
import { getPracticeContext } from "@/lib/auth/context";
import {
  activateOnboardingPractice,
  checkOnboardingSession,
} from "@/features/billing/server/activation";
import {
  additionalPhysicianSeats,
  createCheckoutSession,
  createOnboardingCheckoutSession,
  createPortalSession,
  isBillingConfigured,
  retrieveCheckoutSession,
  TIER_CONFIG,
  TIER_ORDER,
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
  tiers: { tier: Tier; label: string; monthlyEur: number; summary: string }[];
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
      summary: TIER_CONFIG[tier].summary,
    })),
  };
}

export async function startCheckout(input: {
  tier: string;
}): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return { ok: false, error: "Doar administratorul poate gestiona abonamentul." };
  if (!TIER_SET.has(input.tier as Tier)) return { ok: false, error: "Plan invalid." };

  try {
    const result = await createCheckoutSession({
      practiceId: ctx.practiceId,
      tier: input.tier as Tier,
      origin: await origin(),
    });
    if (!result.ok) {
      return {
        ok: false,
        error:
          result.reason === "not_configured"
            ? "Plățile nu sunt încă configurate."
            : result.reason === "already_subscribed"
              ? "Cabinetul are deja un abonament. Pentru schimbarea planului, contactați echipa NeuralMed."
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

// ── Onboarding's last step: "Abonament și plată" ─────────────────────────────
// (docs/plans/stripe-onboarding.md) The admin picks a plan and enters a card
// in an embedded Checkout Session; Stripe starts the subscription with the
// free trial, and only then is the practice activated.

async function onboardingState(practiceId: string): Promise<string | null> {
  const [row] = await db1
    .select({ state: practices.onboardingState })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  return row?.state ?? null;
}

export async function startOnboardingCheckout(input: {
  tier: string;
}): Promise<{ ok: true; clientSecret: string } | { ok: false; error: string }> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return { ok: false, error: "Doar administratorul alege abonamentul." };
  if (!TIER_SET.has(input.tier as Tier)) return { ok: false, error: "Plan invalid." };
  if ((await onboardingState(ctx.practiceId)) !== "billing") {
    return { ok: false, error: "Finalizați întâi pașii anteriori." };
  }

  try {
    const result = await createOnboardingCheckoutSession({
      practiceId: ctx.practiceId,
      tier: input.tier as Tier,
      origin: await origin(),
    });
    if (!result.ok) {
      return {
        ok: false,
        error:
          result.reason === "not_configured"
            ? "Plățile nu sunt încă configurate."
            : "Formularul de plată nu a putut fi pregătit.",
      };
    }
    return { ok: true, clientSecret: result.clientSecret };
  } catch (err) {
    console.error("[billing] onboarding checkout failed:", err instanceof Error ? err.message : err);
    return { ok: false, error: "Formularul de plată nu a putut fi pregătit." };
  }
}

// The return to /onboarding?session_id=… after Stripe confirms the card.
// Bound to the caller's own cabinet; the webhook does the same activation
// independently, so a lost redirect still activates the practice.
export async function confirmOnboardingBilling(input: {
  sessionId: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const ctx = await getPracticeContext();
  if (!canManage(ctx)) return { ok: false, error: "Doar administratorul finalizează configurarea." };
  if (!/^cs_[A-Za-z0-9_]+$/.test(input.sessionId)) {
    return { ok: false, error: "Sesiune de plată invalidă." };
  }

  try {
    const session = await retrieveCheckoutSession(input.sessionId);
    if (!session) return { ok: false, error: "Plățile nu sunt încă configurate." };
    const check = checkOnboardingSession(session, ctx.practiceId);
    if (!check.ok) {
      return {
        ok: false,
        error:
          check.reason === "not_complete" || check.reason === "subscription_not_started"
            ? "Plata nu a fost confirmată. Verificați datele cardului și încercați din nou."
            : "Sesiune de plată invalidă.",
      };
    }
    await activateOnboardingPractice(check);
    return { ok: true };
  } catch (err) {
    console.error("[billing] onboarding confirm failed:", err instanceof Error ? err.message : err);
    return { ok: false, error: "Nu am putut verifica plata. Reîncărcați pagina." };
  }
}
