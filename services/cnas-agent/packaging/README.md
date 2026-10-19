# Agent installers and releases

How the NeuralMed workstation agent is packaged and published. The contract
is `docs/cnas-agent-protocol.md` §9. In short, each release produces:

| Platform | Installer (for people) | Update binary (for the agent) |
|---|---|---|
| `darwin-universal` | `NeuralMed-Agent-{v}.pkg` | `cnas-agent-darwin-universal` |
| `windows-amd64` | `NeuralMed-Agent-{v}-setup.exe` | `cnas-agent-windows-amd64.exe` |

All four files, plus a signed `latest.json`, go to the private Supabase bucket
`agent-releases`. Nothing is downloaded from GitHub; the App hands out short
signed URLs (§9.4).

## Cutting a release

1. Merge the agent changes to `main`.
2. Tag the commit and push the tag:

   ```sh
   git tag agent-v0.2.0
   git push origin agent-v0.2.0
   ```

   The version must be plain `X.Y.Z` and greater than the published one.
   Agents refuse downgrades, and the release script refuses to move
   `latest.json` back unless it is given `--force`.
3. The **agent-release** workflow (`.github/workflows/agent-release.yml`)
   then runs four jobs:
   - **version**: checks the tag and `AGENT_DEFAULT_APP`.
   - **macos** (`macos-15`): runs `go test`, builds arm64 and amd64 with cgo,
     merges them with `lipo`, then builds the `.pkg`. It signs and notarizes
     when the Apple secrets exist.
   - **windows** (`windows-latest`): runs `go test`, builds with cgo
     (mingw-w64 gcc) and `-H=windowsgui`, then builds the setup with Inno
     Setup. It signs when the Windows secrets exist.
   - **publish**: signs every update binary with the release key, verifies
     the signatures, uploads the files, and uploads `latest.json` last.

To rehearse, run the workflow by hand (**Actions → agent-release → Run
workflow**) with a version and **dry_run** ticked. It builds and signs
everything and attaches `latest.json` to the run, but uploads nothing.

Both build scripts check that the `-X` ldflags took effect: `cnas-agent
version` must print the release version, and the `DefaultApp` URL must be in
the binary. Go ignores `-X` silently when a variable is missing.

## Secrets and variables

Set these under **Settings → Secrets and variables → Actions**.

### Required

| Name | Kind | Value |
|---|---|---|
| `AGENT_DEFAULT_APP` | variable | The App URL the tray pairs with, e.g. `https://neuralmed-smoky.vercel.app` |
| `AGENT_RELEASE_SIGNING_KEY` | secret | Base64 of the 32-byte Ed25519 seed. Its public half must be the key compiled into the agent (`bUiRc1qi…OFM=`), or the script refuses to publish. |
| `NEXT_PUBLIC_SUPABASE_URL` | secret | The Supabase project URL |
| `SUPABASE_SECRET_KEY` | secret | The Supabase secret (service) key. The script creates the bucket as private if it is missing, and refuses to publish into a public one. |

### Optional: macOS signing and notarization

Each step runs only when its secrets are set.

| Name | Used for |
|---|---|
| `APPLE_CERTIFICATES_P12` | Base64 of a `.p12` holding both the *Developer ID Application* and *Developer ID Installer* certificates with their keys |
| `APPLE_CERTIFICATES_PASSWORD` | Password of that `.p12` |
| `APPLE_APP_IDENTITY` | e.g. `Developer ID Application: NeuralMed SRL (TEAMID)`: `codesign` with hardened runtime and timestamp, for the app and the standalone update binary |
| `APPLE_INSTALLER_IDENTITY` | e.g. `Developer ID Installer: NeuralMed SRL (TEAMID)`: `productsign` |
| `APPLE_ID`, `APPLE_TEAM_ID`, `APPLE_APP_PASSWORD` | `notarytool submit --wait` and `stapler`. `APPLE_APP_PASSWORD` is an app-specific password. Notarization needs both identities. |

The signed binary has the `com.apple.security.cs.disable-library-validation`
entitlement (`macos/entitlements.plist`). Without it, the hardened runtime
would refuse to load the token vendor's PKCS#11 module.

### Optional: Windows signing

Use one of these two. If both are configured, the PFX wins.

| Name | Kind | Used for |
|---|---|---|
| `WINDOWS_CERTIFICATE_PFX` | secret | Base64 of a code-signing `.pfx`, used by `signtool` in `build-setup.ps1` |
| `WINDOWS_CERTIFICATE_PASSWORD` | secret | Its password |
| `WINDOWS_AZURE_TENANT_ID`, `WINDOWS_AZURE_CLIENT_ID`, `WINDOWS_AZURE_CLIENT_SECRET` | secrets | Azure Trusted Signing (`azure/artifact-signing-action`) |
| `WINDOWS_AZURE_SIGNING_ENDPOINT`, `WINDOWS_AZURE_SIGNING_ACCOUNT`, `WINDOWS_AZURE_CERT_PROFILE` | variables | e.g. `https://weu.codesigning.azure.net/`, the account name and the certificate profile |

## Unsigned builds: what users see

Without the signing secrets, the installers still work, but the operating
system warns the first time.

**macOS:** opening the `.pkg` shows *"NeuralMed-Agent-….pkg" cannot be
opened because it is from an unidentified developer*.
- macOS 13 and 14: right-click (or Control-click) the `.pkg` → **Open** →
  **Open**.
- macOS 15 and later: right-click → Open no longer bypasses the warning.
  Close the dialog, then go to **System Settings → Privacy & Security**,
  scroll down to the message about the `.pkg`, and click **Open Anyway**.

After that, the installer runs normally. The installed app is not
quarantined, so it starts without another warning.

**Windows:** SmartScreen shows *Windows protected your PC*. Click **More
info → Run anyway**. Setup needs no administrator rights.

## What the installers do

**macOS** (`macos/`):
- `build-universal.sh <version> <default-app> <out>`: builds both
  architectures with cgo (minimum macOS 13, as Go 1.27 requires) and runs
  `lipo`.
- `build-pkg.sh <version> <universal-binary> <out-dir>`: builds
  `/Applications/NeuralMed Agent.app`, with `Info.plist` from
  `Info.plist.in` (`ro.neuralmed.agent`, `LSUIElement`). It then runs
  `pkgbuild` and `productbuild`, with optional `codesign`, `productsign` and
  notarization. It writes the `.pkg` and the standalone, signed
  `cnas-agent-darwin-universal` into `<out-dir>`.
- `scripts/preinstall` stops a running agent. `scripts/postinstall` writes
  `~/Library/LaunchAgents/ro.neuralmed.agent.plist` for the console user from
  `ro.neuralmed.agent.plist.in`, then reloads it with `launchctl bootout` and
  `launchctl bootstrap gui/$UID`. The LaunchAgent has `RunAtLoad`, and
  `KeepAlive` set to `{SuccessfulExit: false}`, so quitting from the tray
  (exit 0) keeps the agent stopped and a self-update (exit 75) restarts it.
  If nobody is logged in at install time, the LaunchAgent is skipped.
- Uninstall by hand: `launchctl bootout gui/$(id -u)/ro.neuralmed.agent`,
  then delete `~/Library/LaunchAgents/ro.neuralmed.agent.plist` and
  `/Applications/NeuralMed Agent.app`.

**Windows** (`windows/`):
- `neuralmed-agent.iss`: a per-user Inno Setup installer
  (`PrivilegesRequired=lowest`). It installs to
  `%LOCALAPPDATA%\NeuralMed\Agent\cnas-agent.exe`, adds a Start-menu
  shortcut, sets `HKCU\…\Run\NeuralMedAgent`, and starts the agent at the
  end. The uninstaller stops the agent and removes the Run value. Pairing
  data in `%APPDATA%\NeuralMed\agent` is kept.
- `build-setup.ps1 -Version <v> -Exe <cnas-agent.exe> -OutDir <dir>`: signs
  the exe if a PFX is configured, runs `ISCC`, signs the setup, and copies
  the exe out as `cnas-agent-windows-amd64.exe`.

## Publishing by hand

```sh
AGENT_RELEASE_SIGNING_KEY=… NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SECRET_KEY=… \
  node scripts/agent-release/publish.mjs --version 0.2.0 --dir ./release
```

`--dir` must hold the four files named above. Options:
- `--dry-run` signs and prints `latest.json` without uploading. It accepts
  any key, but warns when the key is not the release key.
- `--partial` publishes a single platform. It merges into a `latest.json` of
  the same version.
- `--out <file>` saves the manifest to a file.

The bucket's file-size limit is the project's global limit (50 MB by
default). A release is about 15 MB per file.
