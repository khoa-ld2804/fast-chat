//! Secure secret storage: opaque session tokens and per-device secrets.

mod desktop;
mod file;
mod keyring;
mod memory;
mod policy;
mod rune;
#[cfg(test)]
mod tests;

pub use desktop::DesktopSecretStore;
pub use file::FileSecretStore;
#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
pub use keyring::KeyringSecretStore;
pub use memory::{MemorySecretStore, SecretStore};
pub use policy::SecretFallback;
#[cfg(any(target_os = "android", target_os = "ios"))]
pub use rune::RuneSecretStore;
