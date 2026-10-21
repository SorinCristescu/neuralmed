# Personal data breach runbook (GDPR Art. 33–34)

> NeuralMed is the **processor** for practice data and the **controller**
> for its own data (site visitors, prospects, newsletter, staff accounts,
> billing). The two cases differ only in who notifies ANSPDCP. The DPA
> (`/dpa` §8) promises the practice notice **within 48 hours** of awareness.
> ANSPDCP must hear from the controller **within 72 hours**.

A breach is any loss of confidentiality, integrity or availability of
personal data: a leaked export, a wrong-tenant read, a lost laptop with
data, a bad deploy that overwrote rows, a compromised vendor account.
Downtime alone is not a breach (see `incident-outage.md`). Data loss or
data in the wrong hands is.

## Hour 0: contain and start the clock

1. Write down **T0 = when we became aware** (not when it happened). Every
   deadline counts from T0.
2. Contain: revoke the leaked key or session, stop deploys, disable the
   affected feature flag, rotate credentials. Do not delete evidence.
3. Open an entry in the incident register (bottom of this file) with T0.

## Hours 0–24: assess

Answer these, in writing, in the register entry:

| Question | Where to look |
|---|---|
| What happened, from when to when? | Sentry, Vercel logs, `git log` of the deploy |
| Which practices are affected? | `audit.access_log` (tier2 reads are logged before the read) |
| Which data categories? Health data (Art. 9)? | Table names touched; tier1 vs tier2 |
| Roughly how many people and records? | Row counts over the window |
| Is the data recoverable? | Supabase PITR window (`restore-drill.md`) |
| Likely consequences for the people? | Health data or CNP exposed = high risk |

## By hour 48: notify each affected practice (we are processor)

E-mail the practice admin from office@neuralmed.io (RO, plain):

> **Subiect: Incident de securitate a datelor — [cabinet]**
>
> Bună ziua, vă anunțăm un incident care a afectat datele cabinetului dvs.
> Ce s-a întâmplat: … Când: … Ce date: … Câte persoane (aprox.): …
> Consecințe probabile: … Ce am făcut deja: … Ce vă recomandăm: …
> Ca operator, cabinetul are obligația să notifice ANSPDCP în 72 de ore de
> la [T0]. Vă trimitem în cel mult 24 de ore toate informațiile de care
> aveți nevoie pentru notificare și vă ajutăm să o completați.
> Persoană de contact: … (telefon, e-mail).

If facts are still missing, send what is known and follow up. Late facts
do not delay the first notice.

## By hour 72: ANSPDCP

- **Practice data:** the practice notifies, using the online form at
  www.dataprotection.ro. We provide the facts and help fill it in.
- **Our own data (we are controller):** we notify ANSPDCP ourselves,
  unless the breach is unlikely to put people at risk. Record that
  reasoning in the register if we do not notify.
- **High risk to people** (e.g. health data or CNP exposed): the controller
  also tells the people affected, in plain language (Art. 34).

## After

- Root cause and fix shipped. Add a regression test (isolation suite if
  cross-tenant).
- Update `docs/compliance/dpia.md` risk rows if the risk was underrated.
- Close the register entry with outcome and dates.

## Incident register

Keep every breach here, even the ones not notified (Art. 33(5)).

| T0 | What | Practices / people | Data | Practice notified | ANSPDCP notified (by whom) | People notified | Closed |
|---|---|---|---|---|---|---|---|
| — | — | — | — | — | — | — | — |

## Founder checklist
- [ ] Walk through this runbook once on a made-up scenario (dated here).
- [ ] Counsel confirms the 48h processor commitment in the DPA.
