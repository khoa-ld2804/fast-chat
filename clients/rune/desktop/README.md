# Desktop packaging assets

`rune bundle` generates the platform bundle metadata from
`[package.metadata.rune.bundle]` in `../Cargo.toml` (`id = dev.fastchat.rune`,
schemes = `fastchat`, min macOS 13.0). This directory holds the files Rune does
not generate, plus per-OS notes.

| File | Purpose |
| --- | --- |
| `linux/dev.fastchat.rune.desktop` | Desktop entry for source/tarball installs and `fastchat://` scheme registration (Rune's bundle emits its own `.desktop` for deb/AppImage). |
| `linux/dev.fastchat.rune.metainfo.xml` | AppStream metadata for software centers; staged into `target/bundle/chat-rune-linux-<arch>/usr/share/metainfo/` by `scripts/build-linux.sh` (Rune's deb/tar.gz omit it; install the file separately). |
| `windows/fastchat.exe.manifest` | PerMonitorV2 DPI + long-path application manifest; embedded automatically by `build.rs` for MSVC (`cargo:rustc-cfg=embedded_windows_manifest`, `/MANIFEST:EMBED`). Optional manual `mt.exe` for non-MSVC toolchains. |
| `macos/FastChat.entitlements` | Empty-by-default entitlements for Developer ID hardened runtime; commented App Sandbox keys for Mac App Store builds. Passed to codesign only when signing. |

## Linux

```sh
# From clients/rune:
timeout 1200 cargo build -p chat-rune --release
# Headless smoke (no window/server needed):
timeout 120 ./target/release/chat-rune --snap /tmp/opencode/rune-platform/linux.png --scene desktop-dark
# Bundle, then post-process tar.gz/deb into xz artifacts <=10,000,000 bytes
# (AppImage needs appimagetool):
timeout 1800 bash scripts/build-linux.sh --no-snap --format linux-dir,tar-gz,deb
```

The Linux outputs are `target/bundle/chat-rune-linux-x86_64.tar.xz`
(<=10,000,000 bytes) and `target/bundle/chat-rune_0.0.1_amd64.deb` (same size
limit; `ar` members `debian-binary`, `control.tar.xz`, `data.tar.xz`, including
`/usr/share/metainfo/dev.fastchat.rune.metainfo.xml`, desktop entry, app icon,
and license files). To install: `sudo apt install ./target/bundle/chat-rune_0.0.1_amd64.deb`.

Deep links: `dpkg`/`rune bundle` install the `.desktop` entry with
`MimeType=x-scheme-handler/fastchat;`. For a manual tarball install:

```sh
install -Dm644 desktop/linux/dev.fastchat.rune.desktop \
  ~/.local/share/applications/dev.fastchat.rune.desktop
install -Dm644 desktop/linux/dev.fastchat.rune.metainfo.xml \
  ~/.local/share/metainfo/dev.fastchat.rune.metainfo.xml
install -Dm644 assets/icons/fastchat.png \
  ~/.local/share/icons/hicolor/256x256/apps/dev.fastchat.rune.png
install -Dm755 target/release/chat-rune ~/.local/bin/chat-rune
update-desktop-database ~/.local/share/applications 2>/dev/null || true
xdg-mime default dev.fastchat.rune.desktop x-scheme-handler/fastchat
xdg-open 'fastchat://auth/callback?code=test&state=test'  # smoke test
```

Rune's runtime URL-scheme claiming is not available on Linux (Rune #5273);
scheme registration is done by the desktop entry/package (or manual
`xdg-mime`). Config path for the secret-file fallback:
`$XDG_DATA_HOME/fastchat-rune/secrets` (or `~/.local/share/...`), mode 0600;
primary store is Secret Service via `secret-tool` (install libsecret: `libsecret` on Fedora,
`libsecret-tools` on Debian/Ubuntu; secrets pass only over stdin).

## macOS

Prerequisites: macOS host, Xcode command line tools, a `Developer ID
Application` certificate in the login keychain (or ad-hoc for local builds),
and for notarization an Apple ID app-specific password or App Store Connect API
key (`xcrun notarytool`).

```sh
# From clients/rune on macOS:
timeout 1800 rune bundle --manifest-path Cargo.toml -p chat-rune --bin chat-rune \
  --format app,app-zip,dmg --category public.app-category.social-networking \
  --entitlements desktop/macos/FastChat.entitlements --out-dir target/bundle
# Signed + notarized:
APPLE_SIGN_IDENTITY="Developer ID Application: Your Name (TEAMID)" \
APPLE_NOTARY_PROFILE=fastchat-notary \
  timeout 2400 rune bundle ... --sign-identity "Developer ID Application: Your Name (TEAMID)" \
  --notarize --out-dir target/bundle
```

Environment/credentials (never commit): `APPLE_SIGN_IDENTITY` (or
`RUNE_BUNDLE_SIGN_IDENTITY`), `APPLE_NOTARY_PROFILE` (keychain profile created
with `xcrun notarytool store-credentials`) or all three of
`APPLE_NOTARY_KEY` (path to the App Store Connect `.p8` key),
`APPLE_NOTARY_KEY_ID`, `APPLE_NOTARY_ISSUER_ID`. `rune bundle` generates
`Info.plist` with `CFBundleURLTypes` (`fastchat`), bundle id
`dev.fastchat.rune`, `LSApplicationCategoryType`, and signs/notarizes the
`.app`/`.dmg` when requested. Keychain secrets use the app's default keychain
access (no entitlement needed for Developer ID); file fallback lives at
`~/Library/Application Support/fastchat-rune/secrets`.

Mac App Store: requires App Store Connect app record, `Apple Distribution`
certificate + provisioning profile, App Sandbox enabled (uncomment the keys in
`macos/FastChat.entitlements`), and `.pkg` upload via `xcrun altool`/
Transporter (Rune emits `.app`/`.dmg`, not `.pkg`; package separately).

## Windows

Prerequisites: Windows 10/11 host (GitHub `windows-latest` runner) with MSVC
Build Tools + Rust `x86_64-pc-windows-msvc`. `win-setup` is Rune's built-in
self-extracting PE launcher (no WiX/NSIS needed). `msix` needs Windows SDK
`makeappx` for packaging. Authenticode signing uses `signtool` (Windows SDK),
`osslsigncode` (Linux/macOS), or `jsign` (Java).

```powershell
# From clients\rune on Windows (PowerShell):
# --publisher must be the signing certificate's subject DN (CN=...), not a display name.
rune bundle --manifest-path Cargo.toml -p chat-rune --bin chat-rune `
  --format win-dir,win-zip,win-setup --publisher "CN=Fast Chat" --out-dir target\bundle
```

Signing env: `WINDOWS_SIGN_TOOL=signtool|osslsigncode|jsign`, `WINDOWS_SIGN_SHA1`
or `WINDOWS_SIGN_PFX` + `WINDOWS_SIGN_PFX_PASS` (or `WINDOWS_SIGN_CMD`),
`WINDOWS_SIGN_TIMESTAMP_URL`. `WINDOWS_PUBLISHER` (or `--publisher`) sets the
MSIX `Identity Publisher`; leave it unset to default to `CN=Rune`, which will
not match a real certificate's MSIX identity. MSIX (`--format msix`) additionally needs `signtool.exe`/`makeappx.exe`
from the Windows SDK on `PATH` and a code-signing cert trusted on target
machines (or a Partner Center identity for Store submission). `rune-notify::register` writes
`HKCU\Software\Classes\AppUserModelId\dev.fastchat.rune` and
`HKCU\Software\Classes\fastchat` on first launch so toasts and `fastchat://`
deep links work for unpackaged `win-zip`/`win-dir` builds; MSIX/installer
packages can declare the protocol there instead and call `adopt`. Secrets use
Windows Credential Manager (generic credentials) with file fallback at
`%LOCALAPPDATA%\fastchat-rune\secrets`.

Windows shortcuts and the `rune` CLI path: `cargo run -p chat-rune -- --snap
out.png --scene desktop-dark` works headless on Windows CI too.

## Deep-link auth flow (all desktop)

1. `src/main.rs` parses `fastchat://...` / `--open <url>` /
   `FASTCHAT_LAUNCH_URI` through `DesktopLifecycle::from_env`.
2. `rune::url_schemes(["fastchat"])` and `rune::single_instance("dev.fastchat.rune")`
   route second-instance links to `App::on_open_url` in the running process
   (`src/lib.rs` `handle_open_url` queues them via `queue_deep_link` into
   `AppState::handle_deep_link` for the auth layer).
3. `LoopbackAuth::bind("/callback")` handles browser loopback redirects;
   `DesktopBrowserAuth::open_url` opens `https://` URLs with `xdg-open`/`open`/
   `start`.
4. On mobile use the `fastchat://` redirect (Android intent filter / iOS
   `CFBundleURLTypes`) and `App::on_open_url` instead of loopback browser
   launch.

## Permissions

- **Linux:** no manifest permissions; notifications use the session bus/portal
  (`org.freedesktop.Notifications` / XDG portal); file dialog uses the XDG
  portal (`xdg-desktop-portal` + backend); keyring uses Secret Service.
- **macOS:** notifications and Keychain may prompt once; no Info.plist usage
  strings needed for file picker/network. Add `NSMicrophoneUsageDescription` /
  `NSCameraUsageDescription` (via `[package.metadata.rune.bundle] usage` or
  `--mic`/`--camera`) only when voice/video capture is implemented.
- **Windows:** notifications require the AppUserModelID registration above; no
  manifest capabilities needed for unpackaged desktop apps. Network access is
  implicit for Win32; MSIX packaged builds need `internetClient` capability in
  the package manifest.
