# Incident & outage runbook (TASK-085)

**Design principle (NFR Reliability / FR-015): manual documentation always
works.** Every AI/vendor outage degrades to a manual path that is already
built — the practice is never blocked from doing medicine on paper-equivalent
terms. This runbook is triage: identify the failing dependency, confirm the
degraded path is available, communicate, recover.

## First 5 minutes

1. What is failing? Check in order: Vercel status → Supabase status →
   vendor dashboards (Deepgram, Anthropic, Twilio, Clerk, Stripe) → Sentry
   (`tags.ops` signals — see docs/runbooks/alerting.md).
2. Is PHI at risk? (Data loss ≠ downtime. Supabase down = downtime; a bad
   deploy writing wrong rows = incident with data implications → stop
   deploys, note the time window for a possible PITR.) If personal data
   was lost, altered or exposed, it is also a breach: start
   `docs/runbooks/data-breach.md` now, because the 48h/72h clocks run from
   this moment.
3. Communicate to affected practices ONLY if the practice-facing surface is
   down (see templates at the bottom).

## Per-dependency degradation map

| Down | What breaks | What still works (tell the practice this) | Recovery |
|---|---|---|---|
| Deepgram / STT | Draft pipeline stalls at transcription | Recording is preserved; **manual note** from the visit page; retry when vendor recovers (TASK-076 button) | Stuck sweep flags visits ≤35min; physician retries |
| Anthropic (Claude) | Extraction, reception agent, assistant | Transcripts + manual completion; reception falls back to handoff tasks; scheduling by staff unaffected | Pipeline retries; degraded drafts auto-created with empty fields |
| spaCy redaction | Pipeline halts BEFORE any LLM call (fail-closed — never bypassed) | Manual note; audio safe | Restart the redaction service; queued extractions resume |
| Twilio WhatsApp | Inbound/outbound patient messaging | Phone still rings at the practice; staff book in-app; queued sends flush when the window reopens | Vendor recovery; check webhook signature config |
| Twilio Voice | AI phone fallback | Calls simply ring at the practice as before forwarding; disable forwarding (`##002#`) if misbehaving | docs/runbooks/phone-forwarding.md |
| Clerk | New logins | Existing sessions (JWT) keep working; intake links (tokenized, no auth) unaffected | Vendor recovery; status page link to practices |
| Stripe | Checkout/billing webhooks | The product keeps working — billing_status only changes via webhooks, no cliff | Replay webhooks from the Stripe dashboard after recovery |
| Supabase (DB) | Everything | — (full outage) | Vendor recovery; if data corruption: PITR per docs/runbooks/restore-drill.md |
| Vercel | The app | WhatsApp bot also down (webhooks) | Vendor recovery; consider `vercel rollback` if it's our deploy |
| Inngest | Async jobs (pipeline, reminders, followups, sweeps, invoices) | Capture + manual notes work; jobs queue and run on recovery (all idempotent) | Vendor recovery; check the Inngest dashboard for stuck runs |

## Deploy-caused incidents

1. `vercel rollback` (or redeploy the previous commit) — Vercel keeps
   immutable deploys; rollback is minutes.
2. If a migration is implicated: migrations here are additive-only by
   convention; do NOT hand-revert schema on production. Assess whether the
   bad writes need a PITR window instead.

## Communication templates (RO, plain, per Voice & Tone)

- **Practice-facing (app down):** „NeuralMed întâmpină o problemă tehnică.
  Datele dumneavoastră sunt în siguranță. Documentarea manuală și agenda pe
  hârtie rămân valabile; vă anunțăm imediat ce revenim."
- **Practice-facing (AI degraded):** „Transcrierea automată este momentan
  indisponibilă. Înregistrările sunt păstrate și vor fi procesate la
  revenire; între timp puteți folosi nota manuală din pagina vizitei."

## Founder checklist

- [ ] Vendor status pages bookmarked; Sentry alert rules live (alerting.md)
- [ ] `vercel rollback` tried once on staging (know the muscle memory)
- [ ] Restore drill executed (restore-drill.md) before pilot PHI
