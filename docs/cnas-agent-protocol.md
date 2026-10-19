# NeuralMed agent protocol (v1)

The NeuralMed agent runs on a clinic workstation. It is the only component
that touches a physician's qualified certificate (USB token, vTOKEN, OS
keystore). The cloud never sees a private key, a PIN or a token password.

Three parties:

- **App**: the Next.js app (`/api/agent/*`). Owns all state (devices,
  certificates, jobs) in Postgres.
- **Hub**: `services/agent-hub`, an always-on Node WebSocket relay. It holds no
  database. It routes jobs from the App to connected agents and results back.
- **Agent**: `services/cnas-agent`, a Go binary on the workstation. It always
  dials out (WSS) and never listens on a port.

All JSON. All binary values are standard base64 (`StdEncoding`, padded) unless
the field name ends in `B64url`.

## 1. Pairing (once per workstation)

1. An admin opens Setări cabinet → CNAS și semnătură → Stații de lucru and
   clicks "Adaugă stație". The App shows an 8-character code (alphabet
   `ABCDEFGHJKMNPQRSTUVWXYZ23456789`, displayed `XXXX-XXXX`). The code is valid
   for 10 minutes and works once. Only its SHA-256 is stored.
2. On the workstation, the agent generates an Ed25519 key pair. It stores the
   private key locally (file mode 0600 in the user config dir; OS keystore
   later).
3. The agent calls:

```
POST {app}/api/agent/pair
{ "code": "ABCD-EFGH",            // dash and case are ignored
  "publicKey": "<32-byte raw Ed25519 public key, base64>",
  "name": "Recepție PC",          // hostname by default, ≤ 80 chars
  "platform": "windows" | "darwin" | "linux",
  "agentVersion": "0.1.0" }

200 { "deviceId": "<uuid>", "practiceName": "Cabinet X", "hubUrl": "wss://…" }
400 { "error": "invalid_request" }
410 { "error": "code_invalid" }     // unknown, used or expired: one answer
```

The agent saves `{ app, deviceId, hubUrl }` to its config.

## 2. Session token (every 45 s while running)

```
POST {app}/api/agent/session
{ "deviceId": "<uuid>",
  "ts": 1760000000000,              // unix ms; App accepts ±60 s
  "nonce": "<16 random bytes, base64>",
  "signature": "<Ed25519 over the UTF-8 bytes of
                 'nm-agent-session\n' + deviceId + '\n' + ts + '\n' + nonce>" }

200 { "token": "<opaque>", "expiresAt": 1760000090000, "hubUrl": "wss://…" }
401 { "error": "clock_skew", "serverTime": 1760000000000 }
401 { "error": "unauthorized" }     // bad signature, unknown or revoked device
```

`clock_skew` is only returned to a genuine, active device: the App checks the
signature first. The agent retries at once with
`ts = serverTime + (time elapsed locally since that response)`, keeps that
offset for later requests, and recomputes it on every new `clock_skew`. A wrong
clock must never look like revocation. Only `unauthorized` is terminal.

The token lives 90 seconds and is opaque to the agent. A revoked device gets
`unauthorized` and stops. The agent shows "Stație deconectată de administrator" and does
not retry until it is paired again.

## 3. Certificate inventory

On start, and on an `inventory` job, the agent lists every certificate that
has a usable private key in its stores, and reports them:

```
POST {app}/api/agent/inventory
Authorization: Bearer <token>
{ "certificates": [
    { "der": "<X.509 DER, base64>",
      "source": "pkcs11" | "cng" | "keychain" | "file",
      "tokenLabel": "eToken 5110" }   // optional
  ] }

200 { "accepted": 2 }
```

The App parses each DER and stores subject, issuer, serial, validity and the
SHA-256 thumbprint of the DER. The inventory replaces the device's previous
list. Never sent: private keys, PINs, token serials beyond the label.

`file` (a PKCS#12 on disk) is for development only. Release builds must not
enable it.

Before login, most tokens hide their private keys. So a certificate counts as
usable when a key with the same `CKA_ID` exists or the token requires login.
A certificate whose key is really missing is listed anyway and fails at `prove`
with `cert_not_found`.

## 4. Hub connection

```
GET {hubUrl}            (WebSocket upgrade)
Authorization: Bearer <token>
```

The hub verifies the token (HMAC, shared secret with the App) and rejects an
expired one with HTTP 401. One socket per device: a new connection replaces
the old one, which closes with 4409.

Agent → hub:

```
{ "type": "hello", "agentVersion": "0.1.0" }
{ "type": "renew", "token": "<new token>" }   // every 45 s
{ "type": "result", "jobId": "<uuid>", "ok": true,  "result": { … } }
{ "type": "result", "jobId": "<uuid>", "ok": false,
  "error": { "code": "user_declined" | "pin_cancelled" | "cert_not_found" |
                     "unsupported" | "internal", "message": "…" } }
```

Hub → agent:

```
{ "type": "job", "job": { "id": "<uuid>", "kind": "<kind>", "payload": { … } } }
```

Close codes from the hub: 4401 token expired, not renewed in time. 4403 device
revoked. 4409 replaced by a newer connection.

- After 4401, an HTTP 401 at the upgrade, or a network drop, the agent gets a
  fresh token and reconnects with backoff (1 s doubling to 60 s, with jitter).
- After 4403 it stops.
- After 4409 it also stops: another instance of the agent took over the device,
  and reconnecting would make the two knock each other off forever.

## 5. Job kinds (v1)

The agent is a dumb executor: it performs exactly the job it is given, and only
the kinds listed here. An unknown kind gets the `unsupported` error.

Execution rules:

- The agent runs jobs one at a time, with a queue of 32. Overflow gets `busy`.
- Each job has a 3-minute deadline in the agent, which returns `timeout`.
- Results are not redelivered. A job running when the socket drops loses its
  result, and the App's own job expiry (`agent_job.expires_at`) closes it.

Error codes in `result.error.code`:

| Code | Meaning |
|---|---|
| `user_declined` | The user declined the confirmation dialog. |
| `pin_cancelled` | The PIN prompt was cancelled. |
| `pin_incorrect` | Wrong PIN. |
| `pin_locked` | The token is locked and needs the PUK. |
| `cert_not_found` | The certificate is not on this workstation. |
| `invalid_request` | The payload is malformed. |
| `timeout` | The job missed the agent's deadline. |
| `busy` | The job queue is full. |
| `unsupported` | Unknown job kind. |
| `internal` | Any other failure. |

### `inventory`

Payload `{}`. The agent re-runs §3, then returns `{ "count": n }`.

### `prove`

The agent proves that the certificate's private key is present, so a physician
can claim a certificate in Profil → Certificatul meu.

```
payload { "thumbprint": "<sha256 hex of DER>",
          "challenge": "<32 bytes, base64>",
          "memberName": "Dr. Ion Pop",
          "practiceName": "Cabinet X" }
```

`memberName` and `practiceName` come from the App, which the agent does not
trust: it strips control characters and caps their length. Everything about the
certificate itself is read locally.

1. The agent finds the certificate by thumbprint. If it is missing, it returns
   `cert_not_found`.
2. The agent shows a native confirmation dialog, built locally:
   "Dr. Ion Pop vrea să conecteze certificatul ‹subject CN› (emis de ‹issuer CN›,
   valabil până la ‹date›) la NeuralMed, cabinetul Cabinet X. Continuați?"
   Declining returns `user_declined`.
3. The token driver, or the agent's own PIN prompt, asks for the PIN. The PIN
   never leaves the process and is never logged.
4. The agent signs the UTF-8 bytes of
   `'nm-cert-proof\n' + jobId + '\n' + challenge` with SHA-256. For RSA keys
   that is PKCS#1 v1.5. For EC keys it is ECDSA with an ASN.1 DER signature.
5. The agent returns `{ "signature": "<base64>", "certificate": "<DER base64>" }`.

The App verifies the signature against the certificate's public key. It then
checks that the thumbprint matches and that the job belongs to the physician
who started it. Only then does it create the `signing_credential`.

### Planned (not v1)

`cms_sign` (CMS/PKCS#7 for SIPE and reports), `cnas_soap` (mTLS call to an
allowlisted host: `www.siui.ro`, `sipe.siui.ro`, `testsiui.siui.ro`,
`testsipe.siui.ro`, ports 443 and 444 only), and `pades_sign`.

## 6. Hub ↔ App

App → Hub:

```
POST {hub}/dispatch      Authorization: Bearer <AGENT_HUB_SECRET>
{ "deviceId": "<uuid>", "job": { "id", "kind", "payload" } }
200 { "delivered": true }  |  404 { "delivered": false }   // device offline

POST {hub}/disconnect    Authorization: Bearer <AGENT_HUB_SECRET>
{ "deviceId": "<uuid>" } → 200 { "closed": true | false }
```

Hub → App (each agent result):

```
POST {app}/api/agent/callback
X-NM-Signature: <hex HMAC-SHA256(AGENT_HUB_SECRET, raw body)>
{ "deviceId": "<uuid>", "jobId": "<uuid>", "ok": bool, "result"?: {…}, "error"?: {…} }
```

The hub also reports presence the same way: `{ "deviceId", "event":
"connected" | "disconnected", "agentVersion"? }`.

## 7. Token format

`base64url(JSON payload) + "." + base64url(HMAC-SHA256(AGENT_JWT_SECRET,
first part))`, with payload `{ "sub": deviceId, "pid": practiceId, "exp": unix
ms }`. The agent must not parse it. The App and the hub share
`src/lib/agent/token.ts`.

## 8. Revocation

Revoking a device in the App does three things:

1. It marks the device `revoked`.
2. It calls hub `/disconnect`, which closes the socket with 4403.
3. It refuses every later `/session` and `/inventory` call.

If the hub call fails, the device still drops within 90 s, because its next
renew cannot get a token.

`cnas-agent unpair` only deletes the local identity. The device row stays
`active` until an admin revokes it in Stații de lucru. A self-unpair endpoint
is a later addition. Revoking a device does not revoke the physician's
`signing_credential` rows. Those belong to the certificate, not the device.
