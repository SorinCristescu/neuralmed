# DPA / sub-processor register (TASK-084)

> Controller: the medical practice (each tenant). Processor: NeuralMed.
> Everyone below is a NeuralMed sub-processor the practice-facing DPA must
> list. "PHI" = special-category health data (GDPR Art. 9). This register is
> reviewed on every new vendor and on every purpose change; the Phase 9
> assistant purpose change is marked ⚠️.

| Vendor | Service | Data reaching it | PHI? | Region / notes |
|---|---|---|---|---|
| Supabase | Postgres + Storage | Full tier1 + tier2 databases, audio recordings, exports | **Yes — primary store** | EU project (PRD § stack). RLS + role separation enforced in-DB. |
| Vercel | App hosting | All request traffic incl. PHI in transit through server functions | Yes (transit) | EU function regions preferred; no PHI at rest. Vercel's DPA (§13.1) puts primary processing in the US (SCCs); DPA covers Pro/Enterprise plans only. |
| Clerk | Auth & orgs | Staff identity (names, emails), patient portal identities (email/phone) | Identity only, no clinical | Patient portal accounts added in Phase 4 (TASK-059). |
| Anthropic | LLM API | (a) redacted transcripts (extraction, summaries); (b) patient-authored reception messages; (c) ⚠️ **Phase 9: treating-physician-own-patient clinical context, un-redacted** — per `docs/decisions/assistant-phi-and-persona.md` | (a/b) minimized; (c) **Yes** | Zero-data-retention org config REQUIRED before (c) is enabled for real practices. |
| Twilio | WhatsApp + Voice | Patient phone numbers, message bodies (may contain patient-written health info), call audio transit | Yes (patient-authored) | BAA-equivalent DPA; media streams transit only. |
| ElevenLabs | STT (Scribe batch + realtime) and TTS | Consultation audio (Scribe), voice-call audio, assistant voice queries (may name patients); text to synthesize incl. ⚠️ spoken-PHI opt-in answers | **Yes — raw audio** | Replaced Deepgram (2026). Zero Retention Mode: Enterprise-only, attested by `ELEVENLABS_ZRM_CONFIRMED=1` + `enable_logging=false` per request (`src/lib/messaging/zrm.ts`). |
| Inngest | Job orchestration | Event payloads — **IDs only, never PHI** (repo-wide convention, `src/inngest/client.ts`) | No | Convention enforced in code review; payloads carry practice/visit ids. |
| Stripe | Billing | Practice business data (name, CUI, card via Stripe-hosted fields) | No | Patients never touch Stripe; invoices to patients are in-app (tier1). |
| PostHog | Product analytics | Event names + entity IDs only (`trackServer` convention — no message bodies) | No | PHI-free by convention; verify on each new event. |
| Sentry | Error tracking | Stack traces; log discipline: no message bodies / PHI in errors | No (by discipline) | Scrubbing rules re-checked at Phase 7 hardening. |
| Resend | Transactional email | Staff emails (invites, future admin digests) | No | Patient email content not sent today. |
| Picovoice | Wake-word (Porcupine WASM) | **None server-side** — audio processed on-device; license telemetry only | No | Net-new for Phase 9 continuous listening (TASK-106); client SDK. |

## Review triggers
- New vendor, new data category to an existing vendor, or a purpose change
  (like ⚠️ Phase 9) → new row/annotation + DPIA delta.
- Annual re-check of each vendor's DPA/SCC status and retention settings.

## Founder sign-off checklist
- [ ] Vendor list matches production config (no unlisted service receives data).
- [ ] Anthropic zero-retention + ElevenLabs Zero Retention Mode verified on the
      live accounts (screenshots/date noted here when done).
- [ ] Practice-facing DPA template updated to list these sub-processors,
      including the ⚠️ Phase 9 purpose change.
- [ ] Reviewed with counsel alongside `docs/compliance/dpia.md`.
