import * as Sentry from "@sentry/nextjs";

// Ops alert signals (TASK-082). Sentry alert rules key on `tags.ops` (see
// docs/runbooks/alerting.md for the rules to configure); the console line
// is the log-based fallback when no DSN is set. Context values are IDs and
// counts ONLY — these signals travel to Sentry, so the PHI discipline is
// the same as for any outbound telemetry.

export type OpsSignal =
  | "scribe_pipeline_failure" // a visit pipeline exhausted its retries
  | "stuck_visit_flagged" // the 15-min sweep found abandoned visits
  | "webhook_error" // a signed webhook failed processing (5xx path)
  | "reception_number_drift"; // a number marked active is not owned in Twilio

export function reportOps(
  signal: OpsSignal,
  context: Record<string, string | number | boolean> = {},
): void {
  console.error(`[ops] ${signal}`, JSON.stringify(context));
  try {
    // No-op without a DSN (Sentry.init never ran) — safe everywhere.
    Sentry.captureMessage(`[ops] ${signal}`, {
      level: "error",
      tags: { ops: signal },
      extra: context,
    });
  } catch {
    // Telemetry must never break the caller.
  }
}
