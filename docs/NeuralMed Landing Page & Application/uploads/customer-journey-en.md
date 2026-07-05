# Customer journey

> This document maps the experience and emotional state across the funnel — from first contact to advocacy. For the step-by-step technical flows and human-in-the-loop points, see `process-flows-en.md`.

---

## 1. The clinic's journey (buyer = owner-physician)

> The buyer is the **owner-physician** — owner of a solo practice or a 2–6 doctor clinic, who is also the admin and a practicing doctor. The purchase is a single fast decision (no committee). In a multi-doctor clinic the journey has a second beat after purchase: getting the *invited* doctors to actually adopt.

### 1.1 Awareness
**Context**: the owner-physician hears about the platform through a direct conversation, a recommendation from another practice, or targeted content (see `marketing-plan-en.md` §3).
**Emotional state**: curiosity mixed with skepticism — they've already seen "digitalization" promises from classic practice-management software (MedSoft, Charisma) that in practice only solve billing.
**Risk**: if the message sounds like "yet another practice software," attention is lost in the first few seconds.
**What matters**: clear differentiation from the existing market — AI-assisted clinical documentation, not just admin.

### 1.2 Consideration
**Context**: direct conversation (see `discussion-questionnaire-en.pdf` as the tool), or independent exploration of materials.
**Emotional state**: active evaluation on two axes — real usefulness for their specific workflow, and trust that the AI won't undermine their clinical control.
**Friction points**: "what if the AI gets a diagnosis wrong" (answer: it doesn't generate a diagnosis, only a note draft from what was said), "who is legally responsible" (answer: they are, same as now — the AI doesn't change who signs).
**Conversion**: the strongest signal — agreeing to be a pilot practice, not just "sounds interesting."

### 1.3 Onboarding
**Context**: the owner sets up the clinic, invites each doctor (with specialty), and each doctor onboards their own availability and forms; upload existing form, AI-proposed field mapping, one-time confirmation.
**Emotional state**: the first real trust test — if the initial mapping is wrong or clunky, the skepticism from 1.2 returns amplified.
**What matters**: speed to first visible value. Onboarding must not take days — initial setup in a single session, with the first note draft generated the same week. In a multi-doctor clinic, each *invited* doctor must clear this same bar individually — the owner's enthusiasm doesn't transfer automatically, so each doctor needs their own first-week "good draft" moment or the seat quietly churns.

### 1.4 Active adoption
**Context**: daily use — automated reception in the background, scribe at every consultation, review at the end of the schedule.
**Emotional state**: moves from "I check everything the AI generates" to "I confirm quickly, I carefully check only the exceptions" — this is the moment of real adoption, not the contract signature.
**Critical moment**: the first 2-3 weeks. If the generated drafts consistently require major edits, they revert to manual writing and silently churn (without cancelling the subscription immediately, but without active use).

### 1.5 Advocacy
**Context**: the physician recommends colleagues — the strongest acquisition channel for this type of product (see `marketing-plan-en.md` §2.2).
**Trigger**: not generic satisfaction, but a concrete moment ("I left at a normal hour three days in a row") they can retell to another physician.
**What enables this**: actively requesting structured feedback at 30 and 90 days, not passively waiting for organic recommendation.

---

## 2. The patient's journey (end user)

### 2.1 First contact
**Channel**: WhatsApp, phone, or, rarely, direct portal.
**Emotional state**: neutral to mildly skeptical if they realize they're talking to a bot — hence the requirement for explicit transparency ("You've reached Practice X, you're speaking with an automated assistant").
**Risk**: if automated triage fails to recognize a real emergency, the consequence is serious — hence deterministic rules, not free-form AI interpretation, for this specific step.

### 2.2 Booking
**Target experience**: faster than a classic phone call, available outside business hours.
**Choosing a doctor** (multi-physician clinics): the patient can ask for a specific doctor or simply request a specialty ("un cardiolog"), and the assistant offers the earliest fit across all matching doctors — the patient never has to know who's free when.
**Note for elderly patients** (specifically relevant for a cardiology practice's profile): the phone remains the preferred channel — the AI fallback on no-answer exists precisely for this segment, not just for those comfortable with WhatsApp.

### 2.3 Pre-visit
**Experience**: short, structured form, completed at home — not an open-ended query that could be interpreted as medical advice.
**Perceived value**: "the doctor already knows why I'm coming" — reduces the feeling of repeating the same information from reception to the exam room.

### 2.4 The visit
**Experience**: the consultation proceeds normally; the only visible difference is the displayed consent for recording.
**Trust moment**: if the physician briefly explains why they're recording ("it helps me not have to write while we talk"), the friction almost entirely disappears — empirically tested in other markets (US), where scribe AI adoption was frequently welcomed by patients who appreciated the increased attention from the physician.

### 2.5 Post-visit
**Experience**: summary in plain language, not jargon — reduces the need to call the practice for clarification.
**Follow-up**: if the physician enabled tracking, a simple message with an easy response (a button, not an essay) — minimal friction for the patient, even though AI classification with conditional escalation runs behind it.

### 2.6 Loyalty
**What matters**: consistency of experience across repeat visits — timely recall for periodic check-ups, without the patient feeling they have to remember it themselves.
**Success signal**: the patient recommends the practice (not the platform — the patient isn't the platform's buyer, their experience with the practice is the product's success proxy).

---

## 3. Synthesis — where trust is lost or gained

| Moment | Risk of loss | How it's protected |
|---|---|---|
| First message from a bot | Patient feels handled impersonally | Explicit transparency + deterministic triage for emergencies |
| Practice onboarding | Incorrect form mapping | One-time confirmation, but carefully verified, never assumed correct |
| First weeks of scribe use | Weak drafts force a return to manual writing | Test STT on Romanian medical content before launch, not after |
| Automated follow-up | Patient feels "managed by a robot" | Minimal friction (button, not conversation), escalation to a human when the signal isn't clearly positive |
| Recommendation | Generic satisfaction doesn't translate into concrete words | Actively requesting structured feedback, not passively waiting |
