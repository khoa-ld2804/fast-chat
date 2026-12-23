# Fast Chat native client (Rune)

One Rust codebase for desktop (Linux, Windows, macOS) and mobile (Android, iOS)
using Rune pinned to git rev `1b5291f3165a121b4a034940a6adf8142fccbda8`. Feature
crates (`chat-auth`, `chat-messaging`, `chat-search`, `chat-forum-docs`,
`chat-projects`, `chat-settings`) build on the foundation crates here.

```text
clients/rune/
├─ Cargo.toml                    # workspace + root bin/lib + rune bundle/android metadata
├─ build.rs                      # Windows optional manifest embedding
├─ src/main.rs                   # desktop entry (single-instance, deep link, rune::run)
├─ src/lib.rs                    # shared app()/app_spec() + Android/iOS entrypoints
├─ mobile/
│  ├─ android/AndroidManifest.xml # permissions, deep-link intent filter, Rune providers
│  ├─ ios/{Info.plist,FastChat.entitlements,Assets.xcassets/,include/,README.md}
│  └─ README.md                  # mobile adapter matrix + host bridges
├─ desktop/
│  ├─ linux/{dev.fastchat.rune.desktop,dev.fastchat.rune.metainfo.xml}
│  ├─ windows/fastchat.exe.manifest
│  ├─ macos/FastChat.entitlements
│  └─ README.md                  # per-OS packaging/signing/deep-link/permissions
├─ scripts/                      # check-platform, build-{linux,macos,windows,android,ios}
├─ ci/github-platform-matrix.yml # mirror of the active repo workflow (.github/workflows/rune.yml)
└─ crates/                       # chat-{proto,core,platform,ui,auth,messaging,...}
```

## Quick commands (from `clients/rune`)

```sh
# Platform adapter tests
timeout 600 cargo test -p chat-platform

# Whole workspace (all 10 member crates, live-core probe tests included)
timeout 1200 cargo check --workspace

# Hard memory gate: real windowed idle + all screen/palette/mode/locale/settings
# states + seeded live signed-in stack; fails if peak RSS or PSS > 40,000,000 B.
# (specs/ignored test: cargo test -p chat-rune --test memory_gate --offline -- --ignored --nocapture)
timeout 600 bash scripts/memory-bench.sh

# Desktop app + headless snapshots (Notebook light is the default theme).
# `desktop-tools` is opt-in: it enables Rune devtools/headless/json/static-html.
# Release/package builds default to lean features (no tooling).
timeout 1200 cargo build -p chat-rune --features desktop-tools
timeout 120 ./target/debug/chat-rune --snap /tmp/out.png --scene notebook-light
timeout 120 ./target/debug/chat-rune --snap /tmp/mobile.png --scene mobile-notebook --size 390x844
timeout 60 ./target/debug/chat-rune --list-scenes
timeout 1200 cargo build -p chat-rune --release   # lean GUI, no --snap/--list-scenes

# Linux packaging (needs pinned Rune CLI + tar/xz/ar/python3; see Scripts)
bash scripts/build-linux.sh --dry-run
bash scripts/build-linux.sh --no-snap --format linux-dir,tar-gz,deb
# Post-processes Rune's tar.gz/deb into <=10,000,000-byte xz artifacts:
#   target/bundle/chat-rune-linux-x86_64.tar.xz
#   target/bundle/chat-rune_0.0.1_amd64.deb  (control.tar.xz + data.tar.xz)
```

## Feature/adapter matrix per OS

`chat-platform` keeps one trait seam (`Platform::default_adapters()`) and selects
per-target implementations:

| Capability | Linux | Windows | macOS | Android | iOS |
| --- | --- | --- | --- | --- | --- |
| Secrets (`SecretStore`) | `secret-tool` (libsecret CLI) Secret Service + 0600 file fallback | `keyring` Credential Manager + file fallback (`%LOCALAPPDATA%`) | `keyring` Keychain + file fallback (`~/Library/Application Support`) | Rune Keystore (`RuneSecretStore`: AndroidKeyStore AES-256-GCM + SharedPreferences) | Rune Keychain (`RuneSecretStore`) |
| Local notifications | `rune-notify` freedesktop/portal | `rune-notify` WinRT toast (HKCU AppUserModelID + `fastchat` scheme registered) | `rune-notify` UNUserNotificationCenter (requires `.app` bundle) | `rune-notify` NotificationManager (+ `POST_NOTIFICATIONS`) | `rune-notify` UNUserNotificationCenter (requires bundle) |
| File picker (`FilePicker`) | `rfd` XDG portal | `rfd` Win32 | `rfd` AppKit | stub — use Rune `Tx::pick_file`/`pick_photos` in UI | stub — use Rune `Tx::pick_file` in UI |
| Browser OIDC (`BrowserAuthService`/`LoopbackAuth`) | loopback TCP + `xdg-open` | loopback TCP + `cmd /C start` | loopback TCP + `open` | loopback TCP works; `open_url` stub → use `fastchat://` deep link | loopback TCP works; `open_url` stub → use `fastchat://` deep link |
| Lifecycle/deep links (`LifecycleService`) | argv/`--open`/`FASTCHAT_LAUNCH_URI`; `App::on_open_url` for running instance | same; toast/deep-link activation via rune-notify registration | same; bundle `CFBundleURLTypes` | `App::on_open_url` via `RuneActivity.onNewIntent` (`fastchat://` intent filter) | `App::on_open_url` via `RuneIosAppDelegate`/`SceneDelegate` (`CFBundleURLTypes`) |
| Single instance | Unix socket (`single-instance`) | Named mutex (`single-instance`) | `flock` temp lock file (`single-instance`) | stub (OS single activity) | stub (OS single scene) |
| Push (`PushService`) | stub (desktop no-op) | stub (desktop no-op) | stub (desktop no-op) | stub — FCM device-token bridge not wired | stub — APNs device-token bridge not wired |
| Packaging (`rune bundle` / scripts) | `linux-dir`, `tar-gz`, `deb`, post-processed to `tar.xz` + xz `deb` ≤10 MB; `appimage` needs `appimagetool` | `win-dir`, `win-zip`, `win-setup` (self-extracting PE), `msix` (makeappx); cross-host NSIS LZMA offline installer (`scripts/installer-windows.nsi`) ≤10 MB | `app`, `app-zip`, `dmg` (+ codesign/notarytool) | `rune android build` APK (SDK/NDK/JDK/kotlinc) | Rune `scripts/ios-app` `.app`/`.ipa` (macOS + Xcode) |
| Rust CI check here | full build/test | `windows-latest` job (not runnable on Fedora); Linux cross-build of `x86_64-pc-windows-gnu` via Zig wrappers (see Scripts) | `macos-15` job | `cargo check -p chat-rune --no-default-features --features mobile-render --target aarch64-linux-android` + real APK built locally | not compilable on Linux (needs Xcode) |

Known gaps (tracked as feature work, not adapter regressions): APNs/FCM push
registration is stubbed on both mobile targets, `BrowserAuthService::open_url`
is desktop-only, mobile `FilePicker` trait is a stub (Rune's async picker is
available to UI code), and Rune's Linux runtime URL-scheme claiming is not
available (desktop entry/`xdg-mime` handles it, Rune #5273).

## Rune feature matrix per target

`rune` is pinned with `default-features = false`. The shared base is
`full-runtime`, `text-edit`, `icons`, `accessibility`, `uber-shaders`;
`text-selection` and `text-full` are implied by `text-edit`/`icons` (not
requested separately). Target-only features are added from root
`[target.'cfg(...)'.dependencies]` so Cargo resolver 2 keeps them off other
targets.

| Target | Compiled Rune features | Not compiled |
| --- | --- | --- |
| Linux desktop (lean release) | base + `x11` | desktop tools (`devtools`, `tooling`, `headless`, `json`, `static-html-snapshot`); media/audio/video, pdf, spellcheck, embedded fonts, desktop-shell/menus/tray/file-dialog/dbus feature, wayland is target-gated in Rune deps |
| macOS desktop (lean release) | base + `metal-backend` | same as Linux minus `x11`; desktop tools opt-in |
| macOS desktop (`--features desktop-tools`) | base + `metal-backend` + `devtools`/`tooling`/`headless`/`json`/`static-html-snapshot` | mobile-only paths |
| Windows desktop (lean release) | base (Rune `target_os = "windows"` cfg compiles direct DX12; `x11`/`metal-backend` absent) | desktop tools by default; `x11`, `metal-backend` |
| Android (`--no-default-features --features mobile-render`) | base (`mobile-render` is an idempotent alias for `rune/uber-shaders`) | `x11`, `metal-backend`, desktop tools/headless/json/tooling, desktop-shell/dbus |
| iOS (`--no-default-features --features mobile-render`) | base + `metal-backend` (via Apple target dependency) | `x11`, desktop tools, desktop-shell/dbus |

What was trimmed and why it is safe:

- `x11` was global before; now only non-Apple/non-Android Unix. On Android/iOS/
  Windows it enabled `rune-transfer/x11`, `rune-host/x11`, `rune-shell/x11`
  feature flags whose code is target-gated, so it added no working X11 path and
  no compiled crate, but polluted the feature graph. Linux keeps it for X11
  windows, clipboard/primary selection, drag-drop fallback and shortcuts.
- `text-selection` was explicit but already implied by `text-edit`; no code
  change. `full-runtime`/`text-edit`/`icons`/`accessibility` are required by
  `rune::App`/`Tx`/`TextEdit`, `chat_ui::icons` + custom TTFs, and
  roles/labels/VoiceOver/TalkBack/AT-SPI/UIA. `icons` pulls `text-full`
  (shaping, system CJK/emoji fallback, rasterizer); `embedded-fonts` is not
  needed because `src/lib.rs` embeds the five app TTFs plus compact Droid Sans Fallback (all UI strings, JIS X 0208, GB2312) and Noto Color Emoji faces.
- `uber-shaders` is in the base: without it Rune boots `Uber::FlatCore`
  (rect + compact glyph only) and logs `skipped unsupported primitive ...`;
  the UI uses rounded corners, borders, alpha, shadows and gradients.
- Apple previously had no `metal-backend` under `default-features = false`,
  so Rune compiled its no-op GPU backend on iOS/macOS. `metal-backend` is now
  added for `cfg(target_vendor = "apple")` (it is target-gated in Rune; no
  effect elsewhere). Linux/Android Vulkan and Windows DX12 require no feature
  switch in this Rune rev (the `direct-*` names are empty forwarder aliases).
- `desktop-tools` is now opt-in (`default = []`), removing Rune devtools/
  headless/json/static-html from release/package builds. `src/main.rs` still
  forwards `--snap`/`--list-scenes` when built with `--features desktop-tools`
  (dev/CI smoke); lean release builds intentionally do not expose tooling.
- Not enabled anywhere: media/audio/video/camera (`media`, `macos-media`,
  `windows-media`), PDF/print/recorder, terminal grid, virtual-list, CSS grid,
  spellcheck/hunspell, desktop-shell menus/tray/native-file-dialog, dbus
  feature (Linux a11y and `rune-notify` still use `rune-dbus` directly),
  embedded fonts, autohint/AAT/TT hinting extras, svg/gif/jpeg/ico/png/woff2
  codecs, wasm/web features. TLS/WS/HTTP/protobuf stay intact in `chat-core`.

Dep-graph delta (`cargo tree --edges normal --offline`, unique crate names):
Linux lean release 258 → 256 crates (−2 from dropping desktop-tools; the
feature-only x11 move changes flags, while `rune-wayland`/`rune-x11` remain in
the Linux checkout); Linux `--features desktop-tools` 258 (unchanged); Android
176 → 176; iOS 176 → 176; Windows 199 (was 212 lines in the old lean log; the
global x11 feature was absent from compiled crates because Rune target-gates
it). The Android/iOS `.so`/binary size is dominated by the Rune `full-runtime`
floor plus TLS/ring, not by the removed flags; see the size evidence below for
measured bytes.

Swift/Apple note: there is no Swift source or Swift static library in this
repo. `chat-rune` produces a Rust `staticlib` (`libchat_rune.a`, exported
`fastchat_rune_create_view` in `mobile/ios/include/FastChatView.h`) linked into
Rune's Objective-C/UIKit host; Rune talks to Apple frameworks through its
zero-dependency `rune-objc` crate (raw `objc_msgSend` declarations). AppKit/
UIKit, Metal, CoreText, CoreGraphics, Foundation, QuartzCore, Security/Keychain
are OS-provided dynamic frameworks (not statically shipped by us). A Swift
static library would only appear if a third-party Swift package were added;
none exists here. We cannot compile or measure the iOS/macOS binary on this
Linux host—CI must run `cargo check` plus `scripts/build-ios.sh` on macOS and
record the `.app`/`.ipa` executable size and `otool -L` framework list (and
review App Store size reports) to verify no unexpected Swift/static libraries
are linked.

## Scripts

All scripts run from anywhere and use `$ROOT = clients/rune`; every script
needs the pinned Rune CLI unless noted:

```sh
cargo install --git https://github.com/anomalyco/rune \
  --rev 1b5291f3165a121b4a034940a6adf8142fccbda8 rune-cli --locked
```

| Script | Host | What it does |
| --- | --- | --- |
| `scripts/check-platform.sh` | Linux/macOS/Windows bash | `cargo test -p chat-platform`, no-default-features stub check, `cargo check -p chat-rune` (lean default) and `--features desktop-tools`, Android target check if installed. |
| `scripts/build-linux.sh` | Linux | Lean release build (no Rune tooling), `rune bundle` (`--format`/`FORMATS`, default `linux-dir,tar-gz,deb`), then `package-linux-xz.sh` repacks tar.gz/deb into ≤10 MB `tar.xz`/xz-deb (`--dry-run`; `--allow-missing-rune` plans without CLI). `--no-snap` accepted; release packaging does not compile `--snap` (use `cargo run -p chat-rune --features desktop-tools -- --snap ...`). Needs `tar`, `xz`, `ar`, `python3`; `linux-dir` must be in formats with tar-gz/deb. |
| `scripts/package-linux-xz.sh` | Linux | Standalone post-processor: stages AppStream metainfo, writes root-owned deterministic `chat-rune-linux-<arch>.tar.xz` and repacks Rune's deb (`ar`: `debian-binary`, `control.tar.xz`, `data.tar.xz`), removes legacy `.tar.gz`, updates `chat-rune.bundle.json`; verifies via `verify-linux-packages.py`. |
| `scripts/build-macos.sh` | macOS | Lean `rune bundle` app/app-zip/dmg; signing passes entitlements, `--no-sign` skips signing; notarization reads Apple env credentials. Headless smoke: `cargo run -p chat-rune --features desktop-tools -- --snap ...`. |
| `scripts/build-windows.ps1` | Windows PowerShell | Lean release build, `rune bundle` win-dir/win-zip/win-setup; `-DryRun`; `-Tools` opts into `desktop-tools` + release `--snap`, `-NoSnap` skips it. |
| `scripts/build-windows-cross.sh` + `scripts/zig-windows-*.sh`, `scripts/zig-windows-bin/*`, `scripts/installer-windows.nsi` | Linux/macOS bash + Zig | Cross-builds `chat-rune.exe` for `x86_64-pc-windows-gnu` using Zig 0.17's bundled MinGW-w64 headers/CRT + lld-link (configured in `.cargo/config.toml`; shims cover gcc/ar/dlltool/windres and embed manifest + icon via `zig rc`). Packages `win-dir`/`win-zip`/`win-setup` via `rune bundle` and, when `makensis` is available, an NSIS 3 LZMA offline installer (`nsis` + `nsis-common` data dir extracted on Linux, pass `NSISDIR=... MAKENSIS=...`). Lean default features; `--features desktop-tools` adds headless tooling. |
| `scripts/build-android.sh` | Linux/macOS/Windows bash + SDK | `rune android build --abi ...` using `[package.metadata.rune.android]` (manifest/lib_name/res), `--release`, `--compact`; passes `--no-default-features --features mobile-render` (lean mobile feature set, no desktop tooling). Needs SDK 35, NDK 27, JDK 17, Kotlin 2.x (`kotlinc`), Rust Android targets. |
| `scripts/build-ios.sh` | macOS + Xcode | Calls pinned Rune `scripts/ios-app` with staged `mobile/ios/Info.plist` copy, `mobile/ios/Assets.xcassets` AppIcon, bundle id `dev.fastchat.rune` (override `IOS_BUNDLE_ID`), `--no-default-features --features mobile-render` (Apple target adds `metal-backend` via `Cargo.toml`); `--no-sign` or `--sign <identity>`, optional `--ipa`/`--push-entitlements`. Needs Rust iOS targets. |
| `scripts/report-size.sh` | Linux/macOS bash | Prints exact decimal-byte/MiB sizes for files or directory trees; `--max-bytes N` fails when the combined size exceeds N (used in CI for Linux release/APK/iOS app reporting; Linux bundle archives enforce ≤10 MB in `package-linux-xz.sh`). |
| `scripts/memory-bench.sh` | Linux + display/session | Samples `/proc/PID/smaps_rollup` (RSS+PSS) and `VmHWM` for demo idle/rest, a 180 s cycle across every screen × palette × light/dark × locale × settings section, and seeded live signed-in idle; fails over 40,000,000 bytes. The 25 MB idle goal is reported as `FLOOR` until reached. Linux release uses vendored Rune CPU/atlas fixes: 2 paint workers, idle outline-cache release, linear atlas rows, `leave_preferences_to_app` (no GSettings/gio/fontconfig worker), subset embedded fonts, and `secret-tool` instead of linking a second zbus stack. |
| `scripts/alloc-budget.sh` | Linux | Counting-allocator test (`tests/alloc_probe.rs`) for per-frame allocation ceilings and boot/teardown accounting. |

The active CI workflow is `/home/khoale/Projects/chat/.github/workflows/rune.yml`
(lint, Linux, Windows, macOS, Android, iOS jobs); `ci/github-platform-matrix.yml`
is a byte-identical copy checked by the workflow, with setup notes in
`ci/README.md`. Linux `deb`/`tar.gz` archives are produced before the
AppStream metainfo is staged, so only `linux-dir` (and the bundled `.deb`
installed root) carries `/usr/share/metainfo`; repackage externally if a
store requires it.

## Platform setup and signing

See `desktop/README.md` and `mobile/ios/README.md` for full per-OS
prerequisites. Summary:

- **Deep-link auth:** custom scheme `fastchat` (`fastchat://auth/callback`).
  Linux: `.desktop` + `xdg-mime default dev.fastchat.rune.desktop x-scheme-handler/fastchat`
  (Rune bundle's `.desktop` already carries the MIME type). macOS: generated
  `Info.plist` `CFBundleURLTypes` via `--schemes` metadata. Windows: unpackaged
  launches call `rune_notify::register` (HKCU protocol + AppUserModelID); MSIX
  should declare the protocol in the package manifest. Android: intent filter
  in `mobile/android/AndroidManifest.xml`. iOS: `CFBundleURLTypes` in
  `mobile/ios/Info.plist`. Route `App::on_open_url` into
  `LifecycleService::queue_uri`; the auth feature consumes
  `take_pending_uri()`.
- **Push setup (when implemented):** iOS needs an Apple Developer Program team,
  App ID with Push Notifications, APNs auth key (`.p8`, Key ID, Team ID),
  `aps-environment` entitlement (present in
  `mobile/ios/FastChat.entitlements`), and `remote-notification` background
  mode in `Info.plist`. Android needs a Firebase project,
  `google-services.json`, FCM HTTP v1 service-account credentials server-side,
  and `POST_NOTIFICATIONS` (already in the manifest). Go core has
  `PushService` RPCs; the client `PushService` trait is still
  `StubPushService`.
- **Signing/store prerequisites:** Linux `.deb`/`.tar.gz` need no signing
  (optionally sign with GPG detached signatures for apt repos); AppImage needs
  `appimagetool`. macOS needs Developer ID Application cert + notarytool
  credentials for distribution; Mac App Store needs Apple Distribution +
  provisioning profile + App Sandbox entitlements (commented in
  `desktop/macos/FastChat.entitlements`) and a separately packaged `.pkg`.
  Windows needs an Authenticode code-signing cert (`signtool`/`osslsigncode`/
  `jsign`); MSIX additionally needs `makeappx` and a trusted cert (Partner
  Center for Store). Android release APK needs SDK 35 + NDK 27 + JDK 17 +
  Kotlin 2.x and Rust targets (`rustup target add aarch64-linux-android
  armv7-linux-androideabi x86_64-linux-android`). A release build needs a
  keystore (`RUNE_ANDROID_KEYSTORE`, `RUNE_ANDROID_STORE_PASS`,
  `RUNE_ANDROID_KEY_ALIAS`, `RUNE_ANDROID_KEY_PASS`); without it
  `--release` falls back to Rune's generated debug keystore. Play Store needs
  an AAB/upload key (Rune emits APKs — convert/upload via Play tooling if
  required). iOS builds need `rustup target add aarch64-apple-ios
  aarch64-apple-ios-sim x86_64-apple-ios`; simulator builds use `--no-sign`,
  device signing passes `--sign <identity>` and only attaches
  `FastChat.entitlements` with `--push-entitlements`.
- **Permissions:** Android manifest declares `INTERNET`,
  `ACCESS_NETWORK_STATE`, `POST_NOTIFICATIONS`; `USE_BIOMETRIC` is commented
  until biometric re-auth is used. iOS has no usage-description prompts for
  networking/file picker/notifications (system notification prompt is
  automatic); camera/mic strings are commented and can be enabled through
  Rune bundle `usage`/`--camera`/`--mic` when those features land. macOS
  notifications/Keychain prompt once; no Info.plist usage strings needed until
  camera/mic. Linux needs XDG portal, a notification daemon, and Secret Service
  (file fallback otherwise).

## Verified on Linux host (Fedora 45 x86_64, 2026-12-21)

Exact commands run from `clients/rune` (with `timeout` wrappers):

```text
timeout 600 cargo test -p chat-platform
  -> 24 passed (2 suites)   [secret, notification, files, browser_auth,
     lifecycle, single_instance, push, Platform tests]
timeout 300 cargo check -p chat-platform --no-default-features
  -> 0 errors (stub path compiles; unused-deps warnings only)
timeout 900 cargo check -p chat-platform --target aarch64-linux-android --no-default-features
  -> 0 errors, 54 crates (Rune Keystore secret store + rune-notify compile for Android)
timeout 600 cargo check -p chat-platform --target aarch64-linux-android
  -> 0 errors (default `desktop` feature does not pull desktop crates on Android)
timeout 600 cargo +1.99.1 check -p chat-platform --target x86_64-pc-windows-gnu
  -> 0 errors, 23 crates (Windows keyring/rfd/rune-notify code compiles)
timeout 600 cargo +1.99.1 check -p chat-platform --target x86_64-pc-windows-gnu --no-default-features
  -> 0 errors, 15 crates
timeout 600 cargo check -p chat-rune --target aarch64-linux-android
  -> 0 errors, 97 crates (app + Android entrypoint compile)
timeout 600 cargo check -p chat-rune --no-default-features --features mobile-render --target aarch64-linux-android
  -> 0 errors, 141 crates (lean mobile features)
timeout 600 cargo check -p chat-rune --no-default-features --features mobile-render --target x86_64-pc-windows-gnu
  -> 0 errors, 40 crates
timeout 1200 cargo check --workspace
  -> 0 errors
timeout 300 cargo test --workspace
  -> 411 passed / 0 failed / 6 ignored (39 suites; default=[] lean + test dev-deps)
timeout 1200 cargo build -p chat-rune
  -> 0 errors (lean Linux debug binary target/debug/chat-rune)
timeout 1200 cargo build -p chat-rune --features desktop-tools
  -> 0 errors (debug binary with Rune headless/devtools tooling)
timeout 120 ./target/debug/chat-rune --snap /tmp/opencode/rune-slim/lean-snap.png --scene desktop-dark
  -> exit 0 (desktop-tools snapshot, 16,386,931-byte PNG)
timeout 120 ./target/debug/chat-rune --snap /tmp/opencode/rune-platform/mobile-snap.png --scene mobile-chat --size 390x844
  -> exit 0, wrote 80.0K PNG
timeout 600 cargo run -p chat-rune --features desktop-tools -- --snap /tmp/opencode/rune-slim/lean-snap.png --scene desktop-dark
  -> exit 0 after default=[] tooling split
timeout 1200 cargo build -p chat-rune --release
  -> 0 errors; 24,482,200-byte lean binary (no Rune tooling)
RUNE_BIN=/tmp/opencode/rune-spike/target/debug/rune timeout 300 bash scripts/build-linux.sh --dry-run
  -> exit 0: "Bundled Fast Chat 0.0.1 (dev.fastchat.rune) [linux-x86_64] (dry-run)"
     plans linux-dir, tar-gz, deb
bash scripts/check-platform.sh
  -> exit 0 (runs platform tests, stub check, app check, Android target check)
bash -n scripts/*.sh; XML/plist/YAML parse checks
  -> all valid
```

Final QA pass (2026-12-21): `cargo fmt --check` exit 0; `cargo clippy
--workspace --all-targets` exit 0 (435 style diagnostics, no `-D warnings`);
`cargo test --workspace` 411 passed / 0 failed / 6 ignored; the ignored
`live_core` probe passed 1/1 against the running Go core + Centrifugo;
`scripts/check-platform.sh` exit 0 with Android SDK/NDK env. Additional
verifications after the Android/packaging pass: a real arm64-v8a
compact APK was built with SDK 35 / NDK 27.2 / JDK 17 / Kotlin 2.0.21 and the
pinned Rune CLI (adaptive launcher icon resources included; see
`mobile/android/res/`). Current arm64-v8a `--release --compact` APK:
**9,888,479 bytes (9.43 MiB; 9.89 MB decimal)** using `opt-level="z"`, fat LTO
(`Cargo.toml`), symbol stripping, `panic="abort"`, Android ICF/gc-sections and
packed relocations, and `--no-default-features --features mobile-render`; this
is under the 10 MB decimal budget. The rebuilt `libchat_rune.so` is
**17,752,440 bytes** (stripped; unstripped 17,752,448; sha256
`3819a38b9eb64b50e2a7dadd04a39881750a15d855fc2cb0e1abdc8cf3d3ffa6`) and the
APK sha256 is `9512181f9bcf903f80e7f4e65a8b948d2e89554be3e43aa6bc2bf73a4e258a00`.
Before the target-feature trim the APK was 9,839,327 bytes and stripped `.so`
17,649,784 bytes; removing the globally-enabled `x11` flag is a compile-time
no-op on Android (all X11 code is target-gated), so the +49,152 B / +102,656 B
delta is from concurrent app source additions (then `src/app.rs`, now split under `src/app/`, plus `src/lib.rs`), not
from Rune feature flags. `zipalign -c -v 4`, `apksigner verify`
(APK Signature Scheme v2+v3, Rune generated debug certificate) and `aapt2 dump
badging` pass. Current lean Linux desktop release binary:
**24,482,200 bytes (23.35 MiB)** (previous default-features tooling binary
26,553,048 bytes; −2,070,848 B) using default `[]` features (no Rune
devtools/headless/json/static-html) while restoring `uber-shaders` (without it
Rune boots `Uber::FlatCore` and skips rounded/gradient/triangle primitives).
Headless `--snap`/`--list-scenes` are dev/CI-only via
`cargo run -p chat-rune --features desktop-tools -- ...`; the lean release
binary does not expose them. Linux bundles:
`chat-rune-linux-x86_64.tar.xz` **8,291,964 bytes** (sha256
`4139fb74f544edb4623251610c1bad4da1c58edf75d66b43a0411dc69c7d3b55`),
`chat-rune_0.0.1_amd64.deb` **8,291,860 bytes** (sha256
`333e8ffc5bde8a715e61166404cbc8e8e39319b2a3ce2fff5d8143773b6542fb`), both
≤10,000,000 bytes (previously 8,979,648 / 8,981,472); root-owned deterministic
archives, `debian-binary`/`control.tar.xz`/`data.tar.xz`; AppStream metainfo
and desktop/icon/license paths included). Both verify with
`scripts/verify-linux-packages.py` (xz stream, payload/hash/mode/owner match
against staging, metainfo XML fields) plus `appstreamcli validate --no-net` on
the staged and extracted metainfo. `dpkg-deb` is absent on this host, so a real
`dpkg -i` install was not run. Windows cross-build on Linux (2026-12-21,
`x86_64-pc-windows-gnu` via Zig 0.17.1 wrappers + pinned Rune CLI, real run
through `scripts/build-windows-cross.sh --no-default-features`):
`target/x86_64-pc-windows-gnu/release/chat-rune.exe` **20,639,232 bytes** (PE32+
GUI, `.rsrc` manifest/icon, `RNWININSTALL_V1` marker; sha256
`1417d1dd160989e7c92ea33fdd4d07c595f2d57093d8d0f298774a1b6ee50e67`);
`chat-rune-windows-x86_64.zip` **10,203,914 bytes** (9.73 MiB, >10,000,000-byte
target; sha256 `bd5e29e928503e9582017ee7be38fdcea1ea3516bd27459df869d36528ec37af`);
Rune `chat-rune-windows-x86_64-setup.exe` **30,843,024 bytes** (sha256
`a96863e1412f8673c92177b68e4da3888b536767530a8e53061ebf031fc3b833` — Rune's
win-setup is the full exe plus a compressed payload, so it cannot meet 10 MB
with a ~20 MB exe); NSIS offline installer
`chat-rune-windows-x86_64-nsis-setup.exe` **8,242,841 bytes** (sha256
`545341419e9846c3de5bd11ddac400aa76884d4cb31631adebeedbed08b05346`, LZMA solid,
per-user Start Menu shortcut + `fastchat://` registration + uninstaller; 7z
lists `chat-rune.exe`, `Assets/fastchat.png`, `licenses/*`, `uninstall.exe`).
The `--features desktop-tools` cross build (keeps headless `--snap`/`--list-scenes`) is
23,666,688-byte exe / 11,345,216-byte zip / 35,011,776-byte win-setup / NSIS
8,997,583 bytes (also ≤10 MB). Tried target size flags: `-C
force-unwind-tables=no` is rejected by rustc for windows-gnu ("target requires
unwind tables"), `-Wl,--icf=all|safe`, `/opt:icf`, `--exclude-libs,ALL` are
rejected as unsupported by Zig's in-process lld-link driver, `--gc-sections`
and `--strip-all` are accepted but already emitted by the release profile with
no size delta, so no Windows rustflags were added to `.cargo/config.toml`.
Not verified on this host: running the exe or installers on Windows (no
wine/Windows/`pwsh`), NSIS install/uninstall runtime behavior, Authenticode
signing, and `msix` (`rune bundle` requires a Windows host with `makeappx`).
Also not verified here: macOS/Xcode builds and codesign/notarytool, Windows
MSVC linker/bundle/signing, iOS simulator/device builds (Linux host), AppImage
packaging (`appimagetool` missing), actual GitHub Actions runs, Android
emulator/device UI launch, and live OS notification/keychain prompts
(unit/compile checks only). Run the workflow in `.github/workflows/rune.yml`
(mirrored at `ci/github-platform-matrix.yml`) and per-OS prerequisites in
`desktop/README.md` / `mobile/ios/README.md` on those hosts.

## Native UI architecture

- **Default appearance:** Notebook **Light** (`Palette::Notebook`,
  `ThemeMode::Light`). All 10 palette × mode combinations remain selectable;
  Notebook uses Caveat (display), Patrick Hand (UI/body) and Geist Mono
  (metadata); other palettes keep Bricolage Grotesque / Geist / Geist Mono.
- **Tokens:** `crates/chat-ui/src/theme.rs` mirrors `palettes.css` +
  `notebook.css`, including dotted 18px sketchbook paper, asymmetric
  hand-cut radii (`Style::corners`), dashed ink borders and offset shadows.
- **Component kit:** `crates/chat-ui/src/kit/**` is the reusable component +
  variant layer (Button, IconButton, Input/Field, Avatar, Card, RoomRow,
  MessageBubble, Composer, ChatHeader, SearchResult, ForumPostCard,
  VoteRail, DocTreeRow, TaskCard, ProjectCard, SettingsSection, AuthCard,
  Toast, …). Feature views compose these components; geometry follows the
  approved web/Penpot desktop frames (rail 52px, sidebar 260px, header 50px)
  and the mobile single-pane layout. `tests/kit_gallery.rs` and
  `tests/kit_api.rs` cover variants and the public catalog.

## Foundation API index

- **`chat-proto`**: `chat_proto::v1` generated prost types + tonic clients.
- **`chat-core`**: `config::{ClientConfig, RealtimeConfig}`,
  `session::{SessionManager, SessionSnapshot}`, `rpc::ChatRpc` trait,
  `realtime::{spawn_realtime, RealtimeChannels, RealtimeGrant,
  fetch_realtime_grant, decode_publication, RealtimeEvent}`,
  `ChatStore` (room/message/read/pending-send state with `room_seq` gap rule).
- **`chat-platform`**: traits + per-OS adapters (see matrix above).
- **`chat-ui`**: `theme::{Palette, ThemeMode, ChatTokens, scale}` (5 palettes ×
  light/dark from web CSS tokens), `kit::*` components/`Style`, legacy
  `primitives::*`, and `shell::{Screen, ConnectionState}` navigation enums.

Detailed handoff notes for feature agents live in
`/tmp/opencode/rune-foundation/NOTES.md`; platform probe evidence in
`/tmp/opencode/rune-platform-report.md`.
