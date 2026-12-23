# Build and package the native client on Windows.
# Release/package builds are lean by default (no Rune devtools/headless tooling);
# pass -Tools for a release build that can run `--snap`/`--list-scenes`.
# Usage: powershell -ExecutionPolicy Bypass -File scripts\build-windows.ps1 [-DryRun] [-NoSnap] [-Tools] [-Formats win-dir,win-zip,win-setup] [-AllowMissingRune]
# Env:
#   RUNE_BIN            rune CLI executable (default: rune on PATH)
#   FORMATS             bundle formats (default: win-dir,win-zip,win-setup)
#   OUT_DIR             bundle output dir (default: target\bundle)
#   WINDOWS_PUBLISHER   publisher DN matching the signing certificate subject (MSIX Identity Publisher), e.g. "CN=Fast Chat"
#   WINDOWS_SIGN_TOOL / WINDOWS_SIGN_SHA1 / WINDOWS_SIGN_PFX / WINDOWS_SIGN_PFX_PASS / WINDOWS_SIGN_TIMESTAMP_URL
param(
    [string]$Formats = $(if ($env:FORMATS) { $env:FORMATS } else { "win-dir,win-zip,win-setup" }),
    [string]$OutDir = $(if ($env:OUT_DIR) { $env:OUT_DIR } else { "target\bundle" }),
    [switch]$DryRun,
    [switch]$NoSnap,
    [switch]$Tools,
    [switch]$AllowMissingRune,
    [Parameter(ValueFromRemainingArguments = $true)]
    [string[]]$ExtraArgs
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$RuneBin = if ($env:RUNE_BIN) { $env:RUNE_BIN } else { "rune" }

$cargoArgs = @("build", "-p", "chat-rune", "--release")
if ($Tools) { $cargoArgs += @("--features", "desktop-tools") }
Write-Host "== cargo $($cargoArgs -join ' ') =="
& cargo @cargoArgs
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

if ($Tools -and -not $NoSnap) {
    $snapOut = if ($env:SNAP_OUT) { $env:SNAP_OUT } else { Join-Path $env:TEMP "fastchat.png" }
    Write-Host "== headless snapshot -> $snapOut =="
    & .\target\release\chat-rune.exe --snap $snapOut --scene desktop-dark
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} elseif (-not $NoSnap) {
    Write-Host "build-windows: lean release build; skipping --snap (pass -Tools for headless tooling)."
}

$runeCmd = Get-Command $RuneBin -ErrorAction SilentlyContinue
if (-not $runeCmd) {
    [Console]::Error.WriteLine("build-windows: '$RuneBin' CLI not found.")
    Write-Host "Install: cargo install --git https://github.com/anomalyco/rune --rev 1b5291f3165a121b4a034940a6adf8142fccbda8 rune-cli"
    if ($AllowMissingRune) {
        Write-Host "build-windows: -AllowMissingRune set; skipping rune bundle."
        exit 0
    }
    exit 1
}

$bundleArgs = @(
    "bundle",
    "--manifest-path", "Cargo.toml",
    "-p", "chat-rune",
    "--bin", "chat-rune",
    "--format", $Formats,
    "--out-dir", $OutDir
)
if ($env:WINDOWS_PUBLISHER) {
    $bundleArgs += @("--publisher", $env:WINDOWS_PUBLISHER)
}
# Rune copies [package.metadata.rune.bundle].icon (PNG) into Assets/ for MSIX/win-dir.
if ($DryRun) {
    $bundleArgs += "--dry-run"
}
if ($ExtraArgs) {
    $bundleArgs += $ExtraArgs
}

Write-Host "== $RuneBin $($bundleArgs -join ' ') =="
& $RuneBin @bundleArgs
exit $LASTEXITCODE
