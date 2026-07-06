# Decision: iOS PWA audio capture — go / Capacitor fallback (TASK-030)

**Status:** ⏳ awaiting real-device test — needs an iPhone with Safari (founder)
**Question:** PRD § Open Questions Q3 — does MediaRecorder in an iOS Safari PWA survive real-world interruptions well enough for the scribe, or do we need the pre-scoped Capacitor thin shell for capture?

## Test harness

`/dev/capture-test` (sign in first — uploads require an authenticated session). It records in **self-contained segments** (the recorder is stopped and restarted per segment rather than using `timeslice`, so every uploaded file is independently playable — this matters on iOS where mp4 fragments from `timeslice` cannot simply be concatenated). Each segment uploads immediately to the private `capture-test` bucket via a signed URL, and a timestamped event log captures exactly what the OS did to the microphone (`mute`/`unmute`/`ended`, visibility changes, pagehide).

For quick iterations use 15s segments; run the final verdict pass at 60s (the production chunk length, FR-006).

## Scenarios (run each on a real iPhone, Safari — both as browser tab and as installed PWA)

| # | Scenario | Pass condition |
|---|---|---|
| 1 | 3+ uninterrupted segments | All segments on server, sizes plausible |
| 2 | Screen lock 30s mid-recording, unlock | At most the in-flight segment lost; event log shows what happened; recording resumable |
| 3 | Incoming phone call (answer, hang up) | Same as above |
| 4 | Switch to another app 30s, return | Same as above |
| 5 | Kill the tab mid-segment, reopen, "Verifică pe server" | All *completed* segments persisted (≤ 60s loss — the FR-006 bound) |

Record per scenario: segments recorded locally vs. persisted on server, and the relevant event-log lines (screenshot or copy-paste — no PHI in this harness, test with gibberish speech).

## Decision criteria

- **✅ GO (PWA):** scenarios 1 and 5 pass fully; 2–4 lose at most the in-flight segment AND recording can be resumed with one tap after returning. Interruption = data loss bounded at 60s is acceptable per FR-006.
- **⚠️ GO with mitigations:** 2–4 stop the mic permanently (track `ended`) but a resume banner restarting `getUserMedia` works reliably → build the resume flow into TASK-034 as a hard requirement.
- **❌ NO-GO → Capacitor:** segments are silently corrupted/empty after interruptions, or Safari refuses to resume the mic without a full reload, or the installed-PWA behavior differs unpredictably from the tab. Then scope the Capacitor thin shell (capture screen only, same Next.js app in a webview) before TASK-034.

## Results

_(fill in after the device test)_

| Scenario | Tab | Installed PWA | Notes |
|---|---|---|---|
| 1 | | | |
| 2 | | | |
| 3 | | | |
| 4 | | | |
| 5 | | | |

iOS version: ______ · device: ______ · date: ______

## Founder sign-off

- [ ] All five scenarios run on a real device (results above)
- [ ] Verdict: __________ (GO / GO with mitigations / NO-GO → Capacitor)
