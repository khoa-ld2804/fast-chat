# iOS host

`chat-rune` ships as a `staticlib` (`fastchat_rune_create_view`) for embedded
SwiftUI/UIKit hosts and as a standalone binary for Rune's `scripts/ios-app`
bundler. Rune's iOS host registers `RuneIosAppDelegate`/`RuneIosSceneDelegate`;
incoming `fastchat://` URLs are delivered to `App::on_open_url` when registered
in Rust.

**Hard requirements:** macOS + Xcode + iOS SDK (`xcodebuild`, `codesign`,
`xcrun simctl`), Rust targets
`aarch64-apple-ios`, `aarch64-apple-ios-sim`, `x86_64-apple-ios`
(`rustup target add aarch64-apple-ios aarch64-apple-ios-sim x86_64-apple-ios`).
Linux cannot build or sign iOS artifacts. Rune's build scripts are not
vendored — point `RUNE_DIR` at a Rune checkout pinned to the same rev as
`clients/rune/Cargo.toml` (`1b5291f3165a121b4a034940a6adf8142fccbda8`), or set
`RUNE_IOS_APP_SCRIPT` directly.

## Standalone build (scripts/build-ios.sh)

```sh
# From clients/rune, macOS only:
RUNE_DIR=/path/to/rune scripts/build-ios.sh --target sim --debug
RUNE_DIR=/path/to/rune scripts/build-ios.sh --target device --release --no-sign
RUNE_DIR=/path/to/rune scripts/build-ios.sh --target device --release \
  --sign "Apple Development: You (TEAMID)" --ipa
# Only with a push-enabled App ID/profile (APNs registration is not wired yet):
RUNE_DIR=/path/to/rune scripts/build-ios.sh --target device --release --sign "..." --push-entitlements
```

The wrapper calls `$RUNE_DIR/scripts/ios-app` with:

- `--manifest-path <clients/rune/Cargo.toml>` (absolute path resolved from the
  script location) `-p chat-rune --bin chat-rune`
- `--name FastChat --display-name "Fast Chat" --bundle-id <bundle id>`
  (default `dev.fastchat.rune`; override with `IOS_BUNDLE_ID`). Rune's
  `ios-app` ignores `--bundle-id` for custom plists, so the wrapper stages a
  temporary copy of `mobile/ios/Info.plist` with `CFBundleIdentifier` and
  `CFBundleURLTypes[0].CFBundleURLName` rewritten via `plutil`, passes it as
  `--info-plist`, and deletes it on exit. The source plist stays
  `dev.fastchat.rune`; a signing identity/provisioning profile/App ID must match
  any overridden bundle id.
- `--info-plist <staged Info.plist copy>` (all keys and icon entries preserved)
- `--icon mobile/ios/Assets.xcassets` — `AppIcon.appiconset` contains opaque
  8-bit RGB PNGs for every iPhone/iPad slot plus the 1024×1024 `ios-marketing`
  icon, compiled into `Assets.car` by Rune's `scripts/ios-app` through
  `xcrun actool`. `Info.plist` declares `CFBundleIconName=AppIcon` and
  `CFBundleIcons`/`CFBundleIcons~ipad` (matching Rune's loose-PNG names as a
  legacy fallback).
- `--version 0.0.1 --deployment-target 15.0 --out target/ios-app` (override with
  `IOS_APP_OUT`)
- `--sign <identity>` / `--no-sign` / `--ipa` passed through as requested
- `--entitlements <plist>` only when explicitly requested via `--entitlements`
  or `--push-entitlements` (or `IOS_ENTITLEMENTS`); `--sign`/`--ipa` do not
  attach entitlements automatically.

`Info.plist` declares `CFBundleURLTypes` scheme `fastchat`, the app icon keys,
and the `RuneIosSceneDelegate` scene manifest. Push notifications are not wired
in the client yet: `mobile/ios/FastChat.entitlements` (`aps-environment`) is
kept for that future work and must not be attached to normal signed builds (a
push-enabled App ID/provisioning profile would be required). Simulator builds
are ad-hoc signed by Rune (`codesign --sign -`) and should omit entitlements.

## Embedded XCFramework

```sh
# Run from the repository root (the crate path is relative to it):
RUNE_DIR=/path/to/rune \
  bash "$RUNE_DIR/scripts/ios-lib" clients/rune \
  --package chat-rune --target sim --release \
  --headers clients/rune/mobile/ios/include --out clients/rune/mobile/ios/RuneView
```

`src/lib.rs` exports `fastchat_rune_create_view()` (returns `+1` retained
`RuneView *`, call on the main thread) plus `rune_ios_open_url(...)` from the
Rune static library. `mobile/ios/include/FastChatView.h` is already provided
and declares `void *fastchat_rune_create_view(void)` plus the `rune_ios_view_*`
helpers. A thin SwiftUI host can pass `fastchat_rune_create_view` to
`RuneHostView(factory:)`.
