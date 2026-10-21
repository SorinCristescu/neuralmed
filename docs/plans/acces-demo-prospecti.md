# Demo access for prospects: one valid link per email

> Rules agreed on 2026-10-21. **Nothing here is implemented yet.** They apply
> once the demo cabinet (`docs/plans/cabinet-demo.md`) and the automation that
> sends the access e-mail (`docs/plans/automatizari.md`) exist.

## Context

The "Programează o demonstrație" form on /contact (`DemoRequestForm`,
`requestDemo`, table `tier1.demo_requests`) has three demo types:

| Type | Required beyond contact + city | The prospect gets |
|---|---|---|
| `link` | nothing | the demo-cabinet access link |
| `online` | days + hour slots | the access link + a call link (one hour) |
| `onsite` | address + days, București only | the access link + a visit |

The access link signs the prospect into their own demo cabinet. In
`cabinet-demo.md` (Step 3 and Step 8) that is a Clerk user with
`demoProspect: { id, expiresAt }` metadata. Each new link therefore means a
new prospect cabinet, so links must be reused, not re-issued.

Today the only guard is `demoFloodCheck`: at most 3 requests per email per
24 h, and 30 per hour overall.

## Rules

### 1. One valid access per email

- Store the access in tier1, one row per normalized email: the prospect id,
  the Clerk user id, `expires_at`, `last_sent_at`, and the request that issued
  it. Any token is stored hashed.
- Validity: **14 days** from issue, the same default as `cabinet-demo.md`
  Step 8.
- On every form submission, look up a non-expired access for the email:
  - **None:** issue a new one and send it.
  - **One exists:** issue nothing. Re-send the **same** link to the **same**
    email, at most once per hour.

### 2. The screen never says whether the email was known

The confirmation is the same whether or not an access already exists, so the
form cannot be used to check if a practice asked for a demo. Wording, per
type:

- `link`: "Am primit cererea. Linkul de acces vine pe email. Dacă ați primit
  deja unul în ultimele 14 zile, vi-l retrimitem pe același, valabil până la
  expirare."
- `online`: "Am primit cererea. Vă confirmăm pe email ziua și ora, iar linkul
  pentru call vine odată cu confirmarea. Linkul de acces la cabinetul demo
  vine pe email; dacă îl aveți deja, rămâne același."
- `onsite`: as `online`, with "ziua vizitei" instead of the call link.

### 3. After expiry

- An expired access can be renewed by a new request: a new link, same
  prospect, cabinet re-seeded.
- At most **2 links per email in 90 days**, so the trial cannot be extended
  forever. Past that cap, the request is still stored and the team decides.

### 4. A prospect with a link who then asks for a meeting

Example: a `link` request, the link arrives, then the same email asks for
`online` or `onsite`.

- **The request is stored.** It is a real step up, not spam, and it creates
  work for the team. It still counts toward the 3-per-day flood guard.
- **No new access.** The existing link stays valid. The e-mail says so.
- **Expiry follows the meeting, but only once it is confirmed.** When the team
  sets the request to **Confirmată**, extend `expires_at` to the confirmed
  day + 14 days if that is later. Never extend on submission: picking a day two
  months away must not buy two months of access.
- **The team sees the context.** In Campanii and Baze de date → Cereri demo,
  a request whose email already has access shows "Are acces demo · expiră
  <data>". Earlier requests from the same email are listed beside it.

### 5. Changes of mind

- **A meeting request still in Nouă, then another meeting request**
  (online → onsite, or new days): store it and mark both "cerere repetată" for
  the team. Nothing is cancelled automatically.
- **The first request is already Confirmată:** same, plus the team is notified
  that the prospect asked for a change.
- **Online or onsite first, then a `link` request:** no new row. Re-send the
  existing link (rule 1).

### 6. Same practice, different emails

This cannot be blocked reliably. Flag requests that share a phone number or a
practice name with an active access ("posibil duplicat") and leave the
decision to the team.

## Open points

- **Manual or automatic sending.** `cabinet-demo.md` Step 8 has a manual
  "Trimite acces demo" button. These rules assume the automation sends it.
  Both can share the same issue-or-resend function.
- `cabinet-demo.md` Step 8 still names `tier1.demo_bookings`. Since 0090 the
  table is `tier1.demo_requests`.
