// Demo mode (docs/plans/cabinet-demo.md). The demo deployment
// (demo.neuralmed.io) runs this same codebase with DEMO_MODE=1, against its
// own Supabase project. Three layers keep it a pure simulator:
//
//   1. configuration: the demo project has no Twilio / Resend / Stripe /
//      VAPID / PostHog keys at all;
//   2. code: every outbound sender returns "simulated" when isDemo() is true;
//   3. this file: a process-wide fetch guard that refuses the messaging
//      hosts outright, and a boot check that refuses to start in demo mode
//      against the production database.
//
// Any one of them alone would be enough. No `server-only` import: the
// instrumentation hook loads this before anything else.
//
// ONE deliberate exception (plan formulare-pacient-e2e, Pas 7): the patient
// forms e-mail really goes out, so a prospect sees the whole flow. It takes
// its own path (sendFormsEmailViaResend → demoMailFetch), which reaches only
// Resend's send endpoint, only for a real-looking address, marked «[Demo]»,
// capped per cabinet per day (lib/demo/mail.ts). Its key is the demo
// project's RESEND_API_KEY; every other sender stays simulated.

export function isDemo(): boolean {
  return process.env.DEMO_MODE === "1";
}

/**
 * Supabase project refs of the PRODUCTION database. Demo mode refuses to
 * start if any database URL points at one of them.
 */
function productionRefs(): string[] {
  return (process.env.PROD_SUPABASE_REFS ?? "tckhftermzbfttpnyxhx")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

const DB_ENV = ["DATABASE_URL_TIER1", "DATABASE_URL_TIER2", "DATABASE_URL_AUDIT", "DATABASE_URL_ADMIN", "NEXT_PUBLIC_SUPABASE_URL"];

/** Throws when demo mode is on and any database/storage URL is production. */
export function assertDemoDatabase(env: Record<string, string | undefined> = process.env): void {
  if (env.DEMO_MODE !== "1") return;
  const refs = (env.PROD_SUPABASE_REFS ?? "tckhftermzbfttpnyxhx").split(",").map((s) => s.trim()).filter(Boolean);
  for (const key of DB_ENV) {
    const value = env[key] ?? "";
    for (const ref of refs) {
      if (ref && value.includes(ref)) {
        throw new Error(
          `[demo] DEMO_MODE=1 but ${key} points at the production Supabase project. Refusing to start.`,
        );
      }
    }
  }
}

/** Hosts the demo must never reach, whatever keys happen to be configured. */
const BLOCKED_HOST_SUFFIXES = [
  "api.twilio.com",
  "twilio.com",
  "api.resend.com",
  "posthog.com",
  "api.stripe.com",
  // Web Push services (also guarded at the sender, which uses node https).
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "notify.windows.com",
  "push.apple.com",
];

export function isBlockedOutbound(url: string): boolean {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return false;
  }
  return BLOCKED_HOST_SUFFIXES.some((s) => host === s || host.endsWith(`.${s}`));
}

let installed = false;
let unguardedFetch: typeof fetch | null = null;

/** Resend's send endpoint: the one URL the demo may reach, for the forms e-mail. */
export const RESEND_SEND_URL = "https://api.resend.com/emails";

/**
 * The demo forms e-mail (lib/demo/mail.ts, plan Pas 7) goes out through this,
 * past the guard below, and nothing else can: any other URL throws. Every
 * other sender keeps hitting the guard and its own isDemo() short-circuit.
 */
export function demoMailFetch(url: string, init: RequestInit): Promise<Response> {
  if (url !== RESEND_SEND_URL) {
    throw new Error("[demo] demoMailFetch only reaches the Resend send endpoint");
  }
  return (unguardedFetch ?? globalThis.fetch)(url, init);
}

/**
 * Replace global fetch with one that refuses the blocked hosts (HTTP 503,
 * `{ "error": "demo_mode" }`) and logs the host only. Fail closed: callers
 * treat it as a failed send, never as a delivered one.
 */
export function installDemoFetchGuard(): void {
  if (installed || !isDemo()) return;
  installed = true;
  const original = globalThis.fetch.bind(globalThis);
  unguardedFetch = original;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (isBlockedOutbound(url)) {
      console.warn(`[demo] outbound request blocked: ${new URL(url).hostname}`);
      return new Response(JSON.stringify({ error: "demo_mode" }), {
        status: 503,
        headers: { "Content-Type": "application/json" },
      });
    }
    return original(input, init);
  }) as typeof fetch;
}

/** Marker id for a message the demo pretended to send. */
export function simulatedId(prefix: string): string {
  return `${prefix}_DEMO_${Math.random().toString(36).slice(2, 10)}`;
}

export { productionRefs };
