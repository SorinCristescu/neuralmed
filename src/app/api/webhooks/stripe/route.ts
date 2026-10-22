import { NextResponse, type NextRequest } from "next/server";
import Stripe from "stripe";

import { trackServer } from "@/lib/analytics-server";
import { reportOps } from "@/lib/observability/alerts";
import { notifyPlatformStaff } from "@/features/platform/server/staffNotify";

import {
  activateOnboardingPractice,
  checkOnboardingSession,
} from "@/features/billing/server/activation";
import type { CheckoutSessionLike } from "@/features/billing/server/stripe";
import {
  applyBillingOutcome,
  interpretStripeEvent,
} from "@/features/billing/server/webhook";
import { sendPracticeAdminEmail } from "@/features/notifications/server/email";

// Stripe webhook (TASK-065, PRD §10). Signature-verified with
// STRIPE_WEBHOOK_SECRET over the RAW body; fail-closed when unset. Lifecycle
// events map to the practice's billing state (interpretStripeEvent, applied
// via applyBillingOutcome). Unhandled event types are acknowledged (200) so
// Stripe stops retrying. No PHI here — this plane is tier1 billing only.

export async function POST(request: NextRequest) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!secret || !key) {
    console.error("[stripe] webhook secret/key unset — rejecting");
    return NextResponse.json({ error: "not configured" }, { status: 503 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "no signature" }, { status: 400 });
  }
  const body = await request.text();

  const stripe = new Stripe(key);
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature, secret);
  } catch {
    // Bad signature or malformed payload — never process.
    return NextResponse.json({ error: "bad signature" }, { status: 400 });
  }

  try {
    const outcome = interpretStripeEvent(
      {
        type: event.type,
        data: { object: event.data.object as unknown as Record<string, unknown> },
      },
      new Date(),
    );
    if (outcome) {
      outcome.eventType = event.type; // billing_events side-log (TASK-111)
      const practiceId = await applyBillingOutcome(outcome);
      // Onboarding's last step: the subscription has started, so the
      // practice leaves 'billing' for 'active' — even if the admin closed
      // the tab before returning to /onboarding.
      if (event.type === "checkout.session.completed") {
        const check = checkOnboardingSession(
          event.data.object as unknown as CheckoutSessionLike,
        );
        if (check.ok) await activateOnboardingPractice(check);
      }
      if (practiceId && event.type === "checkout.session.completed") {
        // Funnel event (TASK-081): the practice became a paying customer.
        await trackServer("subscription_activated", {
          practiceId,
          tier: outcome.patch.subscriptionTier ?? "unknown",
        });
      }
      if (practiceId && outcome.paymentFailed) {
        // High-priority admin path (§3.3, TASK-071): the in-app signal is
        // the grace banner (billing_status drives it); the email is the
        // off-platform nudge — business content only, best-effort.
        console.warn(`[stripe] payment failed for practice ${practiceId} — grace started`);
        // Staff nudge (W5 — TASK-115), best-effort.
        notifyPlatformStaff({
          title: "NeuralMed HQ",
          body: "Plată eșuată la un client — vezi Facturare.",
          url: "/platform/billing",
        }).catch(() => undefined);
        await sendPracticeAdminEmail(
          practiceId,
          "NeuralMed — plata abonamentului a eșuat",
          "Plata abonamentului NeuralMed nu a putut fi procesată. " +
            "Actualizați metoda de plată din Setări → Facturare în următoarele 7 zile " +
            "pentru a evita trecerea în modul doar-citire.\n\nMesaj generat automat.",
        ).catch(() => undefined);
      }
    }
  } catch (err) {
    // The event was authentic; a processing error should retry (5xx), but
    // never leak internals. No PHI in billing events.
    console.error(
      `[stripe] processing ${event.type} failed:`,
      err instanceof Error ? err.message : err,
    );
    reportOps("webhook_error", { webhook: "stripe", eventType: event.type });
    return NextResponse.json({ error: "processing" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
