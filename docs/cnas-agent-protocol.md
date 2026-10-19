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

1. An admin opens Setări cabinet → CNAS și semnătură → Calculatoare and
   clicks "Adaugă calculator". The App shows an 8-character code (alphabet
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
`unauthorized` and stops. The agent shows "Calculator deconectat de administrator" and does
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
| `licence_missing` | `cnas_call`: no CAS licence key set on this computer. |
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
`active` until an admin revokes it in Calculatoare. A self-unpair endpoint
is a later addition. Revoking a device does not revoke the physician's
`signing_credential` rows. Those belong to the certificate, not the device.

## 9. Releases, installers and self-update

The repository is private, so nothing is downloaded from GitHub. Releases are
stored in the private Supabase Storage bucket `agent-releases`, and every
download goes through the App.

### 9.1 Platforms

| Platform id | Installer (humans) | Update binary (agent) |
|---|---|---|
| `darwin-universal` | `NeuralMed-Agent-{version}.pkg` | `cnas-agent-darwin-universal` (arm64 + amd64, cgo) |
| `windows-amd64` | `NeuralMed-Agent-{version}-setup.exe` | `cnas-agent-windows-amd64.exe` (cgo, mingw) |

### 9.2 Storage layout

```
agent-releases/
  {version}/NeuralMed-Agent-{version}.pkg
  {version}/NeuralMed-Agent-{version}-setup.exe
  {version}/cnas-agent-darwin-universal
  {version}/cnas-agent-windows-amd64.exe
  latest.json
```

`latest.json`:

```
{ "version": "0.2.0",
  "publishedAt": "2026-10-19T12:00:00Z",
  "platforms": {
    "darwin-universal": {
      "installer": "0.2.0/NeuralMed-Agent-0.2.0.pkg",
      "binary": "0.2.0/cnas-agent-darwin-universal",
      "sha256": "<hex sha256 of the binary>",
      "signature": "<base64 Ed25519 signature, see 9.3>"
    },
    "windows-amd64": { … same shape … }
  } }
```

### 9.3 Release signature

The release key is Ed25519. Its private half is held offline: the person
cutting a release has it, and so does the CI secret `AGENT_RELEASE_SIGNING_KEY`
(base64 32-byte seed). The public half is compiled into the agent:

```
bUiRc1qi6L1eM5tzv/IZ8ajyWuJ096NvSMWOTQw+OFM=
```

The signature covers the UTF-8 bytes of
`'nm-agent-release\n' + platform + '\n' + version + '\n' + sha256hex`.

The agent installs an update only when all of these hold:

1. the signature verifies against the compiled-in key;
2. the SHA-256 of the downloaded bytes equals `sha256`;
3. `version` is semver-greater than its own version, so a downgrade is refused.

The App's storage, the App itself and TLS are all considered untrusted for
this check.

### 9.4 Update check (agent → App)

```
GET {app}/api/agent/releases/latest?platform=darwin-universal
Authorization: Bearer <session token>

200 { "version", "sha256", "signature", "url": "<signed URL, 10 min>" }
204                    // no release published yet
401 { "error": "unauthorized" }
```

The agent checks this 2 minutes after start and then every 6 hours, with
jitter. It never updates while a job is running.

- **macOS:** the agent replaces the binary inside `NeuralMed Agent.app`,
  writing to a temp file in the same directory and renaming it over the old
  one, then exits with code 75. launchd restarts it (`SuccessfulExit = false`).
- **Windows:** the agent renames the running exe to `*.old`, writes the new
  exe, starts it, and exits. The new process deletes `*.old`.

### 9.5 Installers

**macOS (`.pkg`):**

- Installs `/Applications/NeuralMed Agent.app`. Its `Info.plist` sets
  `LSUIElement=true`, so there is no Dock icon, only the menu-bar icon.
- Installs a per-user LaunchAgent, `ro.neuralmed.agent`, with `RunAtLoad` and
  `KeepAlive = { SuccessfulExit = false }`, which runs the app's binary with no
  arguments. Quitting from the tray exits 0 and stays down. A self-update exits
  75, and launchd restarts it.
- The standalone update binary is codesigned with the same Developer ID as
  the bundle, so swapping it into the bundle keeps the signature valid.
- The binary is signed with Developer ID and the `.pkg` is notarized when the
  CI secrets exist. Otherwise both are unsigned. On macOS 15 and later, the
  user then opens System Settings → Privacy & Security → Open Anyway; on
  older macOS, right-click → Open.
- Requires macOS 13 or later (Go 1.27 targets 13).
- The hardened runtime carries `com.apple.security.cs.disable-library-validation`.
  Without it the signed agent cannot load the token vendor's PKCS#11 module.
- After a self-update the bundle's `Info.plist` still shows the old version,
  and the bundle seal no longer matches. The binary's own signature stays
  valid, so launchd keeps starting it.

**Windows (setup):**

- An Inno Setup installer, per-user, with no admin rights needed.
- Installs to `%LOCALAPPDATA%\NeuralMed\Agent\cnas-agent.exe` and adds a
  Start-menu shortcut.
- Registers start at login under
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` → `NeuralMedAgent`.
- Starts the agent at the end of setup.
- Signed with signtool or Azure Trusted Signing when the CI secrets exist.
  Otherwise SmartScreen warns.

### 9.6 Build-time values (Go ldflags)

- `main.version`, the release version, e.g. `0.2.0`.
- Windows release builds also pass `-H=windowsgui`, so there is no console
  window. Support then reads `agent.log` in the config dir.
- `github.com/neuralmed/cnas-agent/internal/config.DefaultApp`, e.g.
  `https://neuralmed-smoky.vercel.app`. This is the App the tray's pairing
  dialog uses, so the clinic only types the code.

### 9.7 Tray (no arguments = tray mode)

The menu bar (macOS) or notification area (Windows) shows a status line:
*Neasociat*, *Conectat*, *Se reconectează…*, *Deconectat de
administrator* or *Oprit: altă instanță este conectată* (after 4409). The menu items are:

- **Asociază calculatorul…** opens a native input dialog for the code and pairs with
  `DefaultApp`.
- **Certificate** shows the local inventory as a dialog.
- **Pornește la deschiderea sesiunii** is a toggle for the LaunchAgent or Run
  key.
- **Versiune {version}**, followed by **Caută actualizări**.
- **Ieșire**.

The CLI subcommands (`pair`, `run`, `certs`, `unpair`) stay for support use.

## 10. CNAS calls (`cnas_call`, P2)

CNAS technical details: docs/cnas-pias-integration.md.

### 10.1 Overview

The App builds the SOAP request; the agent sends it. Only the agent can open
the connection, because each CNAS call needs three things together
(cnas-pias-integration.md §2):

1. **mTLS** with the physician's qualified certificate, which is on the
   token;
2. **HTTP Basic auth**: user `CUI_CODCAS`, password = the cabinet's CAS
   **licence key**;
3. the **`OSCP_RESPONSE` session header**, obtained from `/OCSP/validator`.

**Patient data (CNP, diagnosis) never goes through the hub or `agent_job`.**
The job carries only an id. The agent fetches the request from the App and
posts the response straight back, both over TLS with its session token. The
App keeps both in `tier2.cnas_submission`, under RLS.

### 10.2 Job

```
{ "type": "job", "job": { "id", "kind": "cnas_call", "payload": { "requestId": "<uuid>" } } }
```

The agent:

1. **Fetches the request:**

   ```
   GET {app}/api/agent/cnas/requests/{requestId}       Authorization: Bearer <token>
   200 { "requestId", "environment": "test"|"prod",
         "service": "SiuiInsuredWS"|"SiuiValidateWS"|"EPrescriptionWS"|"SiuiWS",
         "url": "https://testsiui.siui.ro/svapntws/services/SiuiInsuredWS",
         "ocspUrl": "https://testsiui.siui.ro/OCSP/validator",
         "username": "12345678_CJ",
         "thumbprint": "<sha256 hex of the physician's certificate>",
         "envelope": "<SOAP 1.1 envelope, UTF-8>",
         "timeoutMs": 90000 }      // covers a first PIN entry; the agent clamps to 5–120 s
   404 when the request is unknown, belongs to another device, or was already answered
   ```

2. **Refuses the call when:**
   - the host and port of `url` or `ocspUrl` are not on the allowlist
     (`internal/allowlist`): `invalid_request`;
   - the certificate isn't on this computer: `cert_not_found`;
   - no CAS licence key is set on this computer: `licence_missing`.

3. **Ensures the CNAS session token.** It holds one cached token per
   (host, username). Without one, it sends
   `GET {ocspUrl}?username={username}` with mTLS and Basic auth, and reads the
   `OSCP_RESPONSE` **response header**.

4. **Sends the call:**
   - `POST url` over **HTTP/1.0**, with mTLS;
   - headers: `Content-Type: text/xml; charset=utf-8`, `SOAPAction: ""`,
     `Authorization: Basic …` (pre-emptive), `OSCP_RESPONSE: <token>`,
     `Connection: close`, and no `Expect`;
   - on a 401, or a body showing the token expired, it drops the token, gets a
     new one, and retries **once**.

5. **Posts the outcome:**

   ```
   POST {app}/api/agent/cnas/requests/{requestId}/response    Authorization: Bearer <token>
   { "httpStatus": 200, "contentType": "text/xml…", "body": "<raw response, ≤ 3 MB (Vercel caps request bodies at 4.5 MB)>",
     "durationMs": 840, "tokenRefreshed": false }
   or on transport failure:
   { "transportError": { "code": "tls"|"timeout"|"dns"|"refused"|"too_large"|"other", "message": "…" } }
   A failure at the /OCSP/validator stage is reported as code "other" with a message
   starting "OCSP validator:".
   200 { "accepted": true }
   ```

6. **Completes the job** with `{ "ok": true, "result": {} }`. A failed fetch
   or post gets the usual error codes. The App learns the CNAS outcome only
   from step 5.

The agent logs only the request id, host, HTTP status and duration. It never
logs the envelope or the body.

### 10.3 TLS client

- **Minimum TLS version:** 1.2 by default. `tlsMin` in `config.json` can lower
  it to 1.0, because the CNAS minimum is UNKNOWN (cnas-pias-integration.md §9
  Q3).
- **Server certificate:** always verified against the system roots. The
  agent never skips this, unlike the CNAS sample code.
- **Client certificate:** the physician's, as a `crypto.Signer`. The key must
  be RSA (§1.4).

### 10.4 Licence key and token PIN

- **The CAS licence key** belongs to the cabinet. It is entered once per
  computer, in the tray under "Cheie de activare CAS…", and stored like the
  device key (0600 file; OS keystore later). The agent never sends it to the
  App; it only reports whether one is set, as `licenceSet` in `hello`.
- **The token PIN for mTLS:** at most one prompt per working session. The
  PKCS#11 login is kept for up to 10 hours and dropped when the token is
  removed, the screen locks, or the user quits.
- **Signing a prescription (P3, `cms_sign`)** always shows a confirmation
  dialog. The PIN is still subject to the same session.
