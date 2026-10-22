import "server-only";

import { eq } from "drizzle-orm";

import { mainSiteUrl } from "@/lib/demo/blockedRoutes";
import { isDemo } from "@/lib/demo/mode";
import { db1 } from "@/lib/db/tier1/client";
import { platformServiceSwitch, practices } from "@/lib/db/tier1/schema";

import { parseServiceSwitches, type ServiceSwitches, type TwilioService } from "./serviceSwitchesShape";

// Platform → Clienți: the Voce / WhatsApp switches (0103). One question for
// every Twilio path: "may this cabinet use this service right now?". Off means
// nothing reaches Twilio for it: calls are rejected unanswered, messages are
// not sent.
//
// Production reads the cabinet's own row. The demo deployment has its own
// database and one shared Twilio number for all demo cabinets, so it asks the
// production app for the single «Demo» row instead (GET
// /api/service-switches/demo), cached briefly.

export type { ServiceSwitches, TwilioService } from "./serviceSwitchesShape";

/** Whether `practiceId` may use `service` through Twilio. */
export async function serviceEnabled(practiceId: string, service: TwilioService): Promise<boolean> {
  if (isDemo()) return (await demoSwitches())[service];
  const [row] = await db1
    .select({ voice: practices.voiceEnabled, whatsapp: practices.whatsappEnabled })
    .from(practices)
    .where(eq(practices.id, practiceId))
    .limit(1);
  // An unknown practice uses nothing.
  return row ? row[service] : false;
}

/** The «Demo» row, read from this (production) database. */
export async function readDemoSwitches(): Promise<ServiceSwitches> {
  const [row] = await db1
    .select({ voice: platformServiceSwitch.voiceEnabled, whatsapp: platformServiceSwitch.whatsappEnabled })
    .from(platformServiceSwitch)
    .where(eq(platformServiceSwitch.scope, "demo"))
    .limit(1);
  return row ?? { voice: true, whatsapp: true };
}

// ── Demo deployment: the switches come from the production app ─────────────

const DEMO_CACHE_MS = 30_000;
let demoCache: { value: ServiceSwitches; at: number } | null = null;

/**
 * The demo's switches as the platform set them. Cached 30 s, so flipping a
 * switch reaches the demo within half a minute. If production cannot be
 * reached, the last known value stands; with none yet, the demo stays on
 * (its own daily call cap still bounds the spend).
 */
export async function demoSwitches(
  fetchFn: typeof fetch = fetch,
  now: number = Date.now(),
): Promise<ServiceSwitches> {
  if (demoCache && now - demoCache.at < DEMO_CACHE_MS) return demoCache.value;
  try {
    const res = await fetchFn(`${mainSiteUrl()}/api/service-switches/demo`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2_000),
    });
    const value = res.ok ? parseServiceSwitches(await res.json()) : null;
    if (value) {
      demoCache = { value, at: now };
      return value;
    }
  } catch {
    // fall through to the last known value
  }
  console.warn("[service-switches] demo switches unreachable — using the last known value");
  return demoCache?.value ?? { voice: true, whatsapp: true };
}

/** Tests only. */
export function resetDemoSwitchCache(): void {
  demoCache = null;
}
