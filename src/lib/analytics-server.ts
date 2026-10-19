// Server-side PostHog capture (TASK-054) — the reception funnel events fire
// from webhook/agent paths where posthog-js (src/lib/analytics.ts, client)
// cannot run. Same contract: event ALLOWLIST, IDs and counts only, never
// free text — no keyword, no message body, no patient name ever lands here.

// TASK-081 funnel (PRD § analytics): signup → active → first confirmed
// note. Every event is IDs + enum-ish flags only; edit_distance_bucket is
// the magic-moment quality signal (unchanged | light | significant).
const ALLOWED_SERVER_EVENTS = [
  "booking_completed",
  "triage_escalated",
  "handoff_created",
  "onboarding_step_completed",
  "form_published",
  "visit_recorded",
  "draft_ready",
  "draft_confirmed",
  "edit_distance_bucket",
  "followup_escalated",
  "subscription_activated",
] as const;

export type ServerAnalyticsEvent = (typeof ALLOWED_SERVER_EVENTS)[number];
type AllowedValue = string | number | boolean;

// Never throws, never blocks the caller for long (2s cap): a metrics
// hiccup must not slow a webhook reply or fail a booking.
export async function trackServer(
  event: ServerAnalyticsEvent,
  properties: Record<string, AllowedValue> & { practiceId: string },
): Promise<void> {
  if (!(ALLOWED_SERVER_EVENTS as readonly string[]).includes(event)) return;
  if (isDemo()) return; // demo activity never reaches product analytics
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return;
  const host = process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.posthog.com";
  try {
    await fetch(`${host}/capture/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        api_key: key,
        event,
        // Server events are practice-scoped, not user-scoped.
        distinct_id: `practice:${properties.practiceId}`,
        properties,
      }),
      signal: AbortSignal.timeout(2000),
    });
  } catch (err) {
    console.error(
      `[analytics] ${event} capture failed:`,
      err instanceof Error ? err.message : err,
    );
  }
}
import { isDemo } from "@/lib/demo/mode";
