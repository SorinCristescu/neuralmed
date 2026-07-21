# Alerting runbook (TASK-082)

Sentry is the alerting backbone. The app emits **ops signals** via
`reportOps()` (`src/lib/observability/alerts.ts`) — `captureMessage` calls
tagged `ops:<signal>` — alongside ordinary captured exceptions. Alert rules
are configured in the Sentry UI (they are account state, not code); this
runbook is the checklist for creating them and for verifying the PII scrub
on a live DSN.

## 1. Alert rules to create (Sentry → Alerts → Create Alert)

| Rule | Filter | Threshold | Rationale |
|---|---|---|---|
| Scribe pipeline failures | `tags.ops = scribe_pipeline_failure` | ≥ 3 events / 1h | One failure is a retry story; a cluster means Deepgram/Claude/spaCy is down (PRD § Edge Cases — Scribe). |
| Stuck-visit sweep hits | `tags.ops = stuck_visit_flagged` | ≥ 1 event / 1h | The sweep only fires when the pipeline *lost* work — any hit deserves eyes. |
| Webhook processing errors | `tags.ops = webhook_error` | ≥ 5 events / 10min | Twilio/Stripe retry on 5xx; a burst means the handler (not the vendor) is broken. |
| Unhandled error rate | all issues | ≥ 20 events / 5min | Generic backstop. |

Delivery: email to the founder for all; keep the thresholds until pilot
traffic suggests otherwise.

Note on webhook **4xx**: signature rejections (401/400) are returned before
any processing and are *not* reported as ops signals — a 4xx storm is
visible in the Twilio/Stripe dashboards (their retries) and in Vercel logs.
Only 5xx processing failures page us, because only those are our bug.

## 2. PII scrub — live verification (staging, once per Sentry project)

The scrub itself is unit-tested (`tests/unit/scrub.test.ts`, including the
thrown-error path). The live check proves the DSN wiring runs it:

1. On **staging** (real `SENTRY_DSN`, never production), trigger a test
   error containing PHI-shaped strings, e.g. temporarily add to any server
   action: `throw new Error("test-scrub pacient 1960101223344 tel 0721234567")`.
2. Open the event in Sentry. Verify:
   - [ ] message reads `test-scrub pacient [cnp] tel [phone]`
   - [ ] no `request.data` / `query_string` / `cookies` on the event
   - [ ] no breadcrumbs referencing tier2 modules
3. Remove the test throw. Record the date here: ____________

## 3. Founder checklist

- [ ] Sentry project created, `SENTRY_DSN` set in Vercel (staging + prod)
- [ ] The four alert rules above created and routed to email
- [ ] Live scrub verification (§2) performed on staging and dated
- [ ] PostHog EU key set (`NEXT_PUBLIC_POSTHOG_KEY`) — the TASK-081 funnel
      (signup → active → first confirmed note) builds itself from
      `onboarding_step_completed` → `subscription_activated` →
      `draft_confirmed`; verify the events appear after one staging
      run-through
