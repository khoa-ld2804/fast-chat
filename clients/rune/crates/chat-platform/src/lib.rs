//! Platform adapters for the Rune native client (desktop + mobile from one
//! Rust codebase).
//!
//! The traits are the stable seam feature code depends on:
//! - [`SecretStore`] — opaque session tokens in OS keychain/secret store.
//! - [`NotificationService`] — local notifications (push delivery is separate).
//! - [`FilePicker`] — OS open dialog + dropped-file normalization.
//! - [`BrowserAuthService`] / [`LoopbackAuth`] — OIDC browser handoff.
//! - [`LifecycleService`] — foreground/background + launch URLs.
//! - [`PushService`] — APNs/FCM push token registration (mobile stubs).
//! - [`SingleInstanceGuard`] — one app process per user session.
//!
//! Per-target adapters selected by [`Platform::default_adapters`] for the
//! two product-boundary ports currently wired (`secrets` + `browser_auth`):
//!
//! | Target | Secrets | Browser auth |
//! | --- | --- | --- |
//! | Linux | `keyring` Secret Service (explicit dev file opt-in) | loopback + `xdg-open` |
//! | macOS | Keychain (explicit dev file opt-in) | loopback + `open` |
//! | Windows | Credential Manager (explicit dev file opt-in) | loopback + `rundll32` |
//! | Android | Rune Keystore bridge | `Unsupported` (use deep-link host bridge) |
//! | iOS | Rune Keychain bridge | `Unsupported` (use deep-link host bridge) |
//!
//! Notification, file-picker, lifecycle, push and single-instance adapters
//! remain exported as standalone traits/structs for host bridges; add them to
//! [`Platform`] when a production caller consumes them (push registration and
//! mobile file pickers still require host bridges; see `clients/rune/README.md`).

mod browser_auth;
mod error;
mod files;
mod lifecycle;
mod notification;
mod push;
mod secret;
mod single_instance;

pub use browser_auth::{BrowserAuthService, DesktopBrowserAuth, LoopbackAuth, MemoryBrowserAuth};
pub use error::PlatformError;
pub use files::{FilePicker, PickedFile, RfdFilePicker, StubFilePicker};
pub use lifecycle::{DesktopLifecycle, LifecycleService, MemoryLifecycle};
pub use notification::{
    DesktopNotifier, Notification, NotificationService, PermissionFuture, PermissionState,
    StubNotifier, permission_state_async, request_permission_async,
};
pub use push::{PushPlatform, PushRegistration, PushService, StubPushService};
#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
pub use secret::KeyringSecretStore;
#[cfg(any(target_os = "android", target_os = "ios"))]
pub use secret::RuneSecretStore;
pub use secret::{
    DesktopSecretStore, FileSecretStore, MemorySecretStore, SecretFallback, SecretStore,
};
pub use single_instance::{SingleInstanceGuard, StubSingleInstance, acquire_single_instance};

/// Default OS integration bundle for the current build target.
///
/// Feature agents should take these traits (or this bundle) rather than
/// calling platform crates directly. Only ports with real product callers are
/// bundled; remaining traits are exported standalone above.
pub struct Platform {
    pub secrets: Box<dyn SecretStore>,
    pub browser_auth: Box<dyn BrowserAuthService>,
}

impl Platform {
    /// Build the default adapter set for this target.
    ///
    /// Desktop (Linux/macOS/Windows) gets OS keyring + file fallback and
    /// loopback browser auth. Android/iOS get Rune-backed
    /// Keychain/Keystore secrets and loopback browser auth (or `Unsupported`).
    pub fn default_adapters() -> Self {
        #[cfg(all(
            feature = "desktop",
            any(target_os = "linux", target_os = "macos", target_os = "windows")
        ))]
        let secrets: Box<dyn SecretStore> = Box::new(DesktopSecretStore::default());

        #[cfg(all(
            not(feature = "desktop"),
            any(target_os = "linux", target_os = "macos", target_os = "windows")
        ))]
        let secrets: Box<dyn SecretStore> = Box::new(MemorySecretStore::new());

        #[cfg(any(target_os = "android", target_os = "ios"))]
        let secrets: Box<dyn SecretStore> = Box::new(RuneSecretStore::new("fastchat-rune"));

        #[cfg(not(any(
            target_os = "linux",
            target_os = "macos",
            target_os = "windows",
            target_os = "android",
            target_os = "ios"
        )))]
        let secrets: Box<dyn SecretStore> = Box::new(MemorySecretStore::new());

        Self {
            secrets,
            browser_auth: Box::new(DesktopBrowserAuth),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_adapters_construct_on_host() {
        let platform = Platform::default_adapters();
        let _ = (platform.secrets, platform.browser_auth);
    }
}
