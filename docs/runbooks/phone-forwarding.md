# Runbook: conditional call forwarding to NeuralMed (TASK-075, FR-020)

The Phone AI Fallback answers a patient call **only when the practice does
not** — the practice's own line rings first, and the carrier forwards to the
NeuralMed number on **no-answer / busy / unreachable**. The practice keeps its
own number; nothing changes for callers who reach a human.

## What the practice needs

- A **Premium** subscription (the voice fallback is premium-gated).
- The practice's **NeuralMed voice number** — shown in Settings → Operațional
  once Premium is active (it is the same Twilio number used for WhatsApp).

## Conditional-forwarding codes (Romanian mobile carriers)

These are **GSM supplementary-service codes** dialed from the practice's phone.
`<NR>` is the NeuralMed number in full international form (`+407…`).

| Carrier | Forward on **no answer** | Forward on **busy** | Forward on **unreachable** | Cancel all |
|---|---|---|---|---|
| Orange RO | `**61*<NR>#` | `**67*<NR>#` | `**62*<NR>#` | `##002#` |
| Vodafone RO | `**61*<NR>#` | `**67*<NR>#` | `**62*<NR>#` | `##002#` |
| Digi RO | `**61*<NR>#` | `**67*<NR>#` | `**62*<NR>#` | `##002#` |
| Telekom RO | `**61*<NR>#` | `**67*<NR>#` | `**62*<NR>#` | `##002#` |

- The three GSM codes (`61` no-answer, `67` busy, `62` unreachable) are
  standardized across GSM networks, so the same codes apply to all four RO
  carriers; the **cancel-all** code `##002#` clears every diversion.
- To set the **no-answer ring delay** (5–30 s, in 5 s steps) on carriers that
  support it: `**61*<NR>*11*<seconds>#` (e.g. `*...*11*20#` = 20 s).
- **Landline (RCS/Digi, Telekom fix):** conditional forwarding is configured
  from the operator's self-care portal or by calling support — the GSM codes
  do not apply. Direct the practice to their operator.

## Validation (do this with the pilot practice)

1. Practice sets the **no-answer** code (start with `**61*<NR>#`).
2. Call the practice line and **let it ring out** → the call must reach the
   NeuralMed agent, which self-identifies in Romanian.
3. Call again and **answer within the ring window** → the practice answers
   normally; NeuralMed is never involved.
4. Dial `##002#` to remove forwarding when testing is done.

> ⚠️ **Only one carrier has been validated end-to-end so far.** Confirm the
> exact codes on each carrier's own documentation before onboarding a practice
> on it — MVNOs and business plans occasionally remap these.

## Unforwarding / offboarding

Forwarding is the **practice's** setting, never NeuralMed's — the practice
dials `##002#` to stop it. Downgrading from Premium disables the AI answer
(callers hear a polite "call back / use WhatsApp" message), but the carrier
forwarding stays until the practice cancels it, so always remind them to run
`##002#` on downgrade.
