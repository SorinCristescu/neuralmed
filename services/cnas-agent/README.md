# cnas-agent

The NeuralMed workstation agent. It runs on the clinic PC. It is the only
component that touches a physician's qualified certificate (USB token,
vTOKEN, OS keystore). The cloud never sees a private key, a PIN or a token
password. The wire contract is `docs/cnas-agent-protocol.md`.

This is phase P1: pairing, session tokens, the hub connection, certificate
inventory, and the `prove` job (proof of possession).

## Build

```sh
go build -o cnas-agent ./cmd/cnas-agent
# Release values (protocol §9.6):
go build -ldflags "-X main.version=0.2.0 -X github.com/neuralmed/cnas-agent/internal/config.DefaultApp=https://neuralmed-smoky.vercel.app" \
  -o cnas-agent ./cmd/cnas-agent
```

On Windows, add `-H=windowsgui` to the ldflags for the release build so tray
mode opens no console window. In that build the CLI subcommands print
nothing to a console; use `agent.log` instead.

Checks:

```sh
go vet ./...
go test ./...
```

### Platforms and cgo

| Target | PKCS#11 (`miekg/pkcs11`) | OS keystore (`tailscale/certstore`) |
|---|---|---|
| macOS, `CGO_ENABLED=1` (native build) | yes | Keychain, incl. CryptoTokenKit smart cards |
| macOS, `CGO_ENABLED=0` | no | no |
| Windows, `CGO_ENABLED=0` (plain cross-compile) | no | CNG / CAPI, `CurrentUser\MY` |
| Windows, `CGO_ENABLED=1` (mingw-w64) | yes | CNG / CAPI |
| Linux (cgo) | yes | none |

- PKCS#11 loads the vendor module with `dlopen`, so it needs cgo.
- The macOS Keychain backend uses Security.framework, so it needs cgo too.
  Build macOS releases natively, on a Mac or a macOS CI runner.
- The Windows CNG backend is pure Go (syscalls). A plain
  `GOOS=windows go build` gives a working agent. It sees SafeNet eTokens
  through the SafeNet minidriver, which registers the token's certificates in
  `CurrentUser\MY`. To add the direct PKCS#11 path on Windows as well,
  cross-compile with `CC=x86_64-w64-mingw32-gcc CGO_ENABLED=1`.

### Development certificate store

A PKCS#12 file store exists only behind a build tag. Release builds must
never use it (protocol §3).

```sh
go build -tags devfile -o cnas-agent-dev ./cmd/cnas-agent
NM_AGENT_DEV_P12=/path/test.p12 NM_AGENT_DEV_P12_PASSWORD=… ./cnas-agent-dev run -v
```

## Run

With no arguments the agent runs in **tray mode** (§9.7). This is what the
installers and the LaunchAgent / Run key start. The status line shows one of
*Neasociat*, *Conectat*, *Se reconectează…* or *Deconectat de
administrator*.

The menu items are:
- Asociază calculatorul…
- Certificate
- Pornește la deschiderea sesiunii
- Versiune …
- Caută actualizări
- Ieșire

Logs go to `agent.log` in the config dir. Only one agent runs per user,
enforced by an OS file lock on `agent.lock` in the config dir.

The CLI is still there for support:

```sh
# 1. Admin: Setări cabinet → CNAS și semnătură → Calculatoare → "Adaugă calculator"
cnas-agent pair ABCD-EFGH --app https://app.neuralmed.ro   # optional: --name "Recepție PC"
# 2. Foreground loop
cnas-agent run          # -v for debug logs
# Support: list what the agent can see
cnas-agent certs
# Forget the local pairing (also revoke the station in the App)
cnas-agent unpair
```

### Dev flow against a local App

`http://localhost`, `http://127.0.0.1` and `ws://` to those hosts are
accepted for development. Everything else must be `https://` / `wss://`.

```sh
export NM_AGENT_CONFIG_DIR=$PWD/.agent-dev     # keep dev state out of your real profile
go run ./cmd/cnas-agent pair ABCD-EFGH --app http://localhost:3000
go run ./cmd/cnas-agent run -v
```

## CNAS calls (`cnas_call`, protocol §10)

The App builds the SOAP envelope. The agent fetches it from
`/api/agent/cnas/requests/{id}` and sends it to CNAS. It then posts the raw
answer back to the App. The envelope and the answer never go through the
hub.

`internal/cnas` is a hand-written HTTP/1.0 client over `crypto/tls`:

- **mTLS** uses the physician's RSA certificate through its `crypto.Signer`.
  TLS is capped at 1.2, with PKCS#1 v1.5 signatures. TLS 1.3 would need
  RSA-PSS from the token.
- **Basic auth** uses `CUI_CODCAS` and the CAS licence key.
- **Session token:** the `OSCP_RESPONSE` header from `/OCSP/validator`. It is
  cached per (host, username) and refreshed once on a 401.
- **Request headers:** `SOAPAction: ""` and `Connection: close`.
- **Response:** the body is capped at 3 MB; anything bigger is posted as
  `transportError: too_large`.
- **Server certificate:** always verified against the system roots.
  `tlsMin` in `config.json` can lower the minimum to `"1.0"` or `"1.1"`.
- **Hosts:** only those in `internal/allowlist`, on ports 443 or 444.

**CAS licence key.** Set it in the tray under "Cheie de activare CAS…", or
with `cnas-agent licence set|clear|status`. It is stored in
`<config dir>/cnas-licence` with mode 0600. It is never logged and never sent
to the App; `hello` only carries `licenceSet`.

**Token PIN.** A PKCS#11 login is reused for up to 10 h, so the PIN is asked
for at most once per working session. The login is dropped when:
- the token is removed;
- the agent quits;
- the 10 h are up.

The PIN itself is never cached. A key marked `CKA_ALWAYS_AUTHENTICATE`
therefore asks for it on every signature.

**Logs.** Only the request id, host, HTTP status (or transport error code)
and duration. Never the envelope, the body, the username, the licence key,
the PIN or the token.

**Dev builds (`-tags devfile`) only:**
- the allowlist also accepts `https://127.0.0.1:<port>` and
  `https://localhost:<port>`;
- `NM_AGENT_DEV_CA=/path/ca.pem` adds a CA to the server roots.

Release builds refuse loopback; a test checks this.

## Environment

| Variable | Purpose |
|---|---|
| `NM_AGENT_CONFIG_DIR` | Overrides the config dir. |
| `NM_PKCS11_MODULES` | PKCS#11 module paths, OS path-list separated. Overrides the defaults. |
| `NM_AGENT_DEV_P12`, `NM_AGENT_DEV_P12_PASSWORD` | Dev file store. Only in `-tags devfile` builds. |
| `NM_AGENT_DEV_CA` | Extra CA (PEM) for a local fake CNAS server. Only in `-tags devfile` builds. |

`config.json` can also carry `"pkcs11Modules": [...]`.

Default PKCS#11 candidates (loaded only if present):

- macOS: `/usr/local/lib/libeTPkcs11.dylib`, `/Library/Frameworks/eToken.framework/Versions/Current/libeToken.dylib`, `/usr/local/lib/libIDPrimePKCS11.dylib`
- Windows: `C:\Windows\System32\eTPKCS11.dll`, `C:\Windows\System32\IDPrimePKCS11.dll`
- Linux: `/usr/lib/libeTPkcs11.so`, `/usr/lib/x86_64-linux-gnu/libeTPkcs11.so`, `/usr/lib/libIDPrimePKCS11.so`

## What is stored locally

In `os.UserConfigDir()/NeuralMed/agent/`:

- On macOS that is `~/Library/Application Support/NeuralMed/agent`.
- On Windows it is `%AppData%\NeuralMed\agent`.

The directory has mode 0700 and the files have mode 0600. On Windows the
user-profile ACL protects them instead.

- `config.json`: `{ app, deviceId, hubUrl }`, plus optional `pkcs11Modules`.
- `device.key`: the Ed25519 device private key, as PKCS#8 PEM. It
  authenticates `/session`. It is not a signing certificate.

Never stored and never sent: certificate private keys, PINs, token passwords,
and session tokens. Tokens live in memory for 90 s.

A PIN is asked for at sign time and handed to the token. Then the buffer is
zeroed. The PIN is never logged. `miekg/pkcs11` copies it into C memory for
`C_Login` and frees that copy without wiping it. We cannot reach that copy.

If the token has a protected authentication path (a pinpad or the driver's
own dialog), the agent does not prompt; the driver does.

The macOS Keychain and Windows CNG show their own PIN prompts. Job and job
payloads are never logged, only the job id and kind.

## Layout

```
cmd/cnas-agent        subcommands: pair, run, certs, unpair
internal/protocol     wire types, signed strings (session + proof)
internal/config       config dir, config.json, device key
internal/api          /api/agent/pair, /session, /inventory; session token cache
internal/hub          WebSocket client: hello, 45 s renew, jobs, backoff, close codes
internal/certstore    Store interface; PKCS#11, OS keystore, devfile PKCS#12
internal/pin          PinPrompter (native dialog)
internal/confirm      Confirmer + the Romanian prove text
internal/dialog       osascript / PowerShell+WinForms / zenity / terminal
internal/jobs         inventory, prove; unknown kinds → unsupported
internal/allowlist    CNAS host/port allowlist (for cnas_soap)
internal/agent        wiring shared by `run` and the tray; pairing
internal/tray         tray mode: status, menu, icons (generated)
internal/autostart    LaunchAgent / HKCU Run / XDG autostart
internal/update       release check, signature verification, replace + restart
internal/instance     single-instance lock
internal/testpki      test certificates (tests only)
```

New job kinds go in the `jobs.Executor.Handle` switch.

## TODO

- [x] Tray icon and menu (`internal/tray`, fyne.io/systray).
- [x] Start at login toggle (`internal/autostart`).
- [x] Self-update (`internal/update`). It checks an Ed25519-signed release
      against the compiled-in key (§9.3–9.4). Signing and notarization
      belong to packaging.
- [ ] Move `device.key` into the OS keystore (Keychain, or a DPAPI/CNG key).
- [ ] `cms_sign`: CMS/PKCS#7 for SIPE and reports (`github.com/digitorus/pkcs7`
      over `crypto.Signer`).
- [x] `cnas_call` (§10).
- [ ] Drop the token login when the screen locks (§10.4). On macOS that
      means watching the `com.apple.screenIsLocked` distributed
      notification; on Windows, `WTSRegisterSessionNotification`. Not done
      yet; today only the 10 h cap, token removal and quit end a login.
- [ ] CNAS cookies: the CNAS sample shares a cookie container across calls.
      The agent sends none. Revisit if test calls fail.
- [ ] `pades_sign`.
- [ ] RSA-PSS through PKCS#11 (`CKM_RSA_PKCS_PSS`), if CNAS ever needs it.
- [ ] PIN caching policy per session or token, if UX requires it. Today the
      agent asks once per operation.
