# CI workflows

The active workflow is `.github/workflows/rune.yml`. `github-platform-matrix.yml`
is a byte-identical copy for local reference; the workflow's `lint` job fails
if the two diverge. Edit both (or copy `.github/workflows/rune.yml` here).

Jobs:

| Job | Runner | What it verifies |
| --- | --- | --- |
| `lint` | `ubuntu-24.04` | `actionlint` on the workflow, synced `ci/` copy, shell syntax, XML/plist validation, desktop-file and AppStream validation. |
| `linux` | `ubuntu-24.04` | `chat-platform` tests, `cargo check --workspace`, Android Rust cross-check, release app build + headless snapshot, `rune bundle` Linux dir/tar-gz/deb then `package-linux-xz.sh` (<=10,000,000-byte `tar.xz` + xz-repacked deb); uploads targeted `rune-linux` artifacts (`.deb`, `.tar.xz`, linux-dir, bundle JSON). |
| `windows` | `windows-latest` | `chat-platform` tests, release app build + headless snapshot, `rune bundle` win-dir/zip/setup (plus signed setup/MSIX on non-PR runs when PFX secrets exist); uploads `rune-windows` artifacts. |
| `macos` | `macos-15` | `chat-platform` tests, release app build + headless snapshot, `rune bundle` app/zip/dmg (signed + notarized when Apple secrets exist), iOS-slice Rust check; uploads `rune-macos` artifacts. |
| `android` | `ubuntu-24.04` | Android Rust checks, `rune android build --release --compact` APK with SDK 35 / NDK 27 / JDK 17 / Kotlin 2.0.21 (release-signed when secrets exist, otherwise debug-signed); uploads `rune-android` artifacts. |
| `ios` | `macos-15` | iOS Rust checks, simulator app via `scripts/build-ios.sh --target sim --debug`, unsigned device app via `scripts/build-ios.sh --target device --release --no-sign`; uploads `rune-ios` artifacts. |

Notes/prerequisites:

- Toolchain is pinned to Rust `1.99.1` (`../rust-toolchain.toml`) and Rune to
  git rev `1b5291f3165a121b4a034940a6adf8142fccbda8`. Local `rune` CLI:
  `cargo install --git https://github.com/anomalyco/rune --rev 1b5291f3165a121b4a034940a6adf8142fccbda8 rune-cli --locked`.
- iOS builds need a macOS runner with Xcode and Rust targets
  `aarch64-apple-ios`, `aarch64-apple-ios-sim`, `x86_64-apple-ios`.
- Android builds need SDK 35, NDK 27.2.12479018, JDK 17, Kotlin 2.x
  (`kotlinc` on `PATH`; Rune compiles with `-jvm-target 11`), and Rust targets
  `aarch64-linux-android`, `x86_64-linux-android` (plus
  `armv7-linux-androideabi` for that ABI).
- Optional release-signing repository secrets (PR checks stay unsigned):
  - macOS: `APPLE_SIGN_IDENTITY`, and either `APPLE_NOTARY_PROFILE` or all three
    of `APPLE_NOTARY_KEY` (`.p8` contents or file path), `APPLE_NOTARY_KEY_ID`,
    `APPLE_NOTARY_ISSUER_ID`.
  - Windows: `WINDOWS_SIGN_PFX` (base64-encoded `.pfx`), `WINDOWS_SIGN_PFX_PASS`,
    optional `WINDOWS_PUBLISHER` (certificate subject DN, e.g. `CN=Fast Chat`;
    defaults to the PFX certificate subject). Signing runs on non-PR runs only
    and needs `signtool.exe`/`makeappx.exe` from the Windows SDK.
  - Android: `RUNE_ANDROID_KEYSTORE` (base64-encoded keystore),
    `RUNE_ANDROID_STORE_PASS`, `RUNE_ANDROID_KEY_ALIAS`, `RUNE_ANDROID_KEY_PASS`.
    Used only on `main`/tags; otherwise the release APK falls back to Rune's
    generated debug keystore (CI prints a notice).
- Local host commands verified on Linux (Fedora 45 x86_64) are recorded in
  `../README.md` under "Verified on Linux host".
