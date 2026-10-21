"use client";

import posthog from "posthog-js";

// PostHog (EU cloud) — TASK-012. Event ALLOWLIST only (PRD § Security
// Considerations): IDs and counts, never free text. Adding an event name
// here is a review event; property values are constrained to primitives so
// no one can smuggle a transcript into a payload.
const ALLOWED_EVENTS = [
  "onboarding_step",
  "draft_confirmed",
  "edit_distance_bucket",
  "appointment_booked",
  "form_published",
] as const;

export type AnalyticsEvent = (typeof ALLOWED_EVENTS)[number];
type AllowedValue = string | number | boolean;

let initialized = false;

function ensureInit(): boolean {
  const key = process.env.NEXT_PUBLIC_POSTHOG_KEY;
  if (!key) return false;
  if (!initialized) {
    posthog.init(key, {
      api_host:
        process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.posthog.com",
      autocapture: false, // allowlist means allowlist — no DOM capture
      capture_pageview: false,
      // Nothing stored on the device: a localStorage/cookie id would need
      // consent (Law 506/2004) and a cookie banner. See /confidentialitate.
      persistence: "memory",
    });
    initialized = true;
  }
  return true;
}

export function track(
  event: AnalyticsEvent,
  properties?: Record<string, AllowedValue>,
) {
  if (!(ALLOWED_EVENTS as readonly string[]).includes(event)) {
    // Runtime guard for JS callers; TS already prevents this.
    return;
  }
  if (!ensureInit()) return;
  posthog.capture(event, properties);
}

export function identifyPractice(practiceId: string) {
  if (!ensureInit()) return;
  posthog.group("practice", practiceId);
}
