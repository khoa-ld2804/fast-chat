# Mobile hosts (Android + iOS)

Both targets reuse `src/lib.rs` (`chat_rune::app()` shared with desktop) and
`chat-platform`'s target adapters:

- **Secrets:** `RuneSecretStore` (`rune::credentials::Credentials::system()`)
  — Android Keystore (AES-256-GCM + app-private SharedPreferences) and iOS
  Keychain via `rune-shell`.
- **Notifications:** `rune-notify` — Android `NotificationManager` with
  `POST_NOTIFICATIONS` permission request; iOS `UNUserNotificationCenter`.
- **Deep links:** `fastchat://auth/callback?...` routed from Android
  `Intent.ACTION_VIEW` (`onCreate`/`onNewIntent`) and iOS
  `application:openURL:`/`scene:openURLContexts:` into `App::on_open_url`.
  Wire that hook to `LifecycleService::queue_uri`.
- **Loopback OIDC:** `LoopbackAuth` works on device loopback; mobile can use
  either loopback + in-app browser/deep link or the `fastchat://` redirect.
  `BrowserAuthService::open_url` returns `Unsupported` on mobile until a host
  browser bridge is added (use `App::on_open_url` deep-link flow or add a
  JNI/ObjC open-URL shim).
- **File picker:** `chat-platform::FilePicker` is a stub on mobile; Rune's UI
  has its own async `Tx::pick_file`/`pick_photos` dialogs in the feature layer.
- **Push:** `PushService` is `StubPushService` on all targets. APNs/FCM device
  token registration is a host-plugin task (see `README.md` at `clients/rune`
  for prerequisites and server-side needs).
- **Android adaptive icon:** `mobile/android/res` provides `mipmap-anydpi-v26/`
  `ic_launcher.xml` + `ic_launcher_round.xml` with a vector foreground
  (`drawable/ic_launcher_foreground.xml`) on `@color/ic_launcher_background`
  (`minSdk 26`, so no legacy raster mipmaps are needed). `Cargo.toml`
  `[package.metadata.rune.android] res = "mobile/android/res"` feeds Rune's
  `aapt2` resource step.

Build entrypoints: `../scripts/build-android.sh`, `../scripts/build-ios.sh`.

Prerequisites:

- **Shared:** `rustup target add aarch64-linux-android x86_64-linux-android`
  for Android Rust checks (add `armv7-linux-androideabi` for that ABI), and the
  pinned Rune CLI (`cargo install --git https://github.com/anomalyco/rune --rev 1b5291f3165a121b4a034940a6adf8142fccbda8 rune-cli --locked`).
- **Android:** Android SDK 35 (platform + build-tools 35.0.0), NDK 27
  (`ANDROID_HOME`/`ANDROID_SDK_ROOT` + `ANDROID_NDK_HOME`), JDK 17 on `PATH`,
  and Kotlin 2.x `kotlinc` (`KOTLIN_HOME` or `PATH`; Rune compiles with
  `-jvm-target 11`, which Kotlin 1.3 rejects). `scripts/build-android.sh`
  defaults to ABI `x86_64`; pass `--abi arm64-v8a` or `--abi armeabi-v7a` for
  devices. Release signing uses `RUNE_ANDROID_KEYSTORE`,
  `RUNE_ANDROID_STORE_PASS`, `RUNE_ANDROID_KEY_ALIAS`, `RUNE_ANDROID_KEY_PASS`;
  without `RUNE_ANDROID_KEYSTORE`, `--release` falls back to Rune's generated
  debug keystore (installable for testing, not for distribution).
- **iOS:** macOS + Xcode + iOS SDK, and Rust targets
  `aarch64-apple-ios`, `aarch64-apple-ios-sim`, `x86_64-apple-ios`. See
  `ios/README.md` for signing/entitlements (`FastChat.entitlements` is only
  attached when explicitly requested; APNs push is not wired yet).
