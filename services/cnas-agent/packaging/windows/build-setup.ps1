<#
.SYNOPSIS
  Builds NeuralMed-Agent-{version}-setup.exe and the self-update binary
  cnas-agent-windows-amd64.exe (docs/cnas-agent-protocol.md §9.1, §9.5).

.EXAMPLE
  ./build-setup.ps1 -Version 0.2.0 -Exe ..\..\dist\cnas-agent.exe -OutDir ..\..\dist\out

.NOTES
  Optional Authenticode signing with a PFX, only when both are set:
    WINDOWS_CERTIFICATE_PFX       base64 of the .pfx file
    WINDOWS_CERTIFICATE_PASSWORD  its password
  Azure Trusted Signing is done by the workflow (azure/artifact-signing-action)
  around this script; pass -SkipSigning there.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory)] [string] $Version,
  [Parameter(Mandatory)] [string] $Exe,
  [Parameter(Mandatory)] [string] $OutDir,
  [string] $Iscc = $env:ISCC,
  [switch] $SkipSigning
)

$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest

if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must be X.Y.Z, got '$Version'" }
if (-not (Test-Path -LiteralPath $Exe -PathType Leaf)) { throw "Exe not found: $Exe" }

function Find-Iscc {
  param([string] $Hint)
  if ($Hint -and (Test-Path -LiteralPath $Hint)) { return $Hint }
  $cmd = Get-Command iscc.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  foreach ($p in @(
      "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
      "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
      "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe")) {
    if ($p -and (Test-Path -LiteralPath $p)) { return $p }
  }
  throw 'ISCC.exe (Inno Setup 6) not found. Install it (choco install innosetup) or pass -Iscc.'
}

function Find-SignTool {
  $cmd = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  $kits = "${env:ProgramFiles(x86)}\Windows Kits\10\bin"
  $found = Get-ChildItem -Path $kits -Recurse -Filter signtool.exe -ErrorAction SilentlyContinue |
    Where-Object { $_.FullName -match '\\x64\\' } |
    Sort-Object FullName -Descending | Select-Object -First 1
  if (-not $found) { throw 'signtool.exe not found (Windows SDK).' }
  return $found.FullName
}

$pfxB64 = $env:WINDOWS_CERTIFICATE_PFX
$pfxPassword = $env:WINDOWS_CERTIFICATE_PASSWORD
$signWithPfx = (-not $SkipSigning) -and $pfxB64 -and $pfxPassword
$pfxPath = $null
$signtool = $null

function Invoke-Sign {
  param([string] $Path)
  if (-not $signWithPfx) { return }
  Write-Host "==> signtool sign $Path"
  & $script:signtool sign /f $script:pfxPath /p $pfxPassword /fd SHA256 `
    /tr http://timestamp.digicert.com /td SHA256 /d 'NeuralMed Agent' $Path
  if ($LASTEXITCODE -ne 0) { throw "signtool sign failed for $Path" }
  & $script:signtool verify /pa $Path
  if ($LASTEXITCODE -ne 0) { throw "signtool verify failed for $Path" }
}

$here = Split-Path -Parent $MyInvocation.MyCommand.Path
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir = (Resolve-Path -LiteralPath $OutDir).Path
$stage = Join-Path ([IO.Path]::GetTempPath()) ("nm-agent-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $stage | Out-Null

try {
  if ($signWithPfx) {
    $pfxPath = Join-Path $stage 'cert.pfx'
    [IO.File]::WriteAllBytes($pfxPath, [Convert]::FromBase64String($pfxB64))
    $signtool = Find-SignTool
  } elseif (-not $SkipSigning) {
    Write-Host '==> WINDOWS_CERTIFICATE_PFX / _PASSWORD not set: unsigned build'
  }

  $stagedExe = Join-Path $stage 'cnas-agent.exe'
  Copy-Item -LiteralPath $Exe -Destination $stagedExe
  Invoke-Sign $stagedExe

  $isccPath = Find-Iscc $Iscc
  Write-Host "==> $isccPath"
  & $isccPath /Qp "/DAppVersion=$Version" "/DSourceExe=$stagedExe" "/O$OutDir" (Join-Path $here 'neuralmed-agent.iss')
  if ($LASTEXITCODE -ne 0) { throw "ISCC failed ($LASTEXITCODE)" }

  $setup = Join-Path $OutDir "NeuralMed-Agent-$Version-setup.exe"
  if (-not (Test-Path -LiteralPath $setup)) { throw "ISCC did not produce $setup" }
  Invoke-Sign $setup

  # The self-update binary is the exact exe packed into the installer.
  $update = Join-Path $OutDir 'cnas-agent-windows-amd64.exe'
  Copy-Item -LiteralPath $stagedExe -Destination $update -Force

  Write-Host "==> $setup"
  Write-Host "==> $update"
} finally {
  Remove-Item -LiteralPath $stage -Recurse -Force -ErrorAction SilentlyContinue
}
