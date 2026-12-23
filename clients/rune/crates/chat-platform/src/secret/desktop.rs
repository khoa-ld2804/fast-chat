#[cfg(test)]
use std::path::PathBuf;

use crate::PlatformError;

use super::file::FileSecretStore;
#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
use super::keyring::KeyringSecretStore;
use super::memory::SecretStore;
use super::policy::SecretFallback;

/// Desktop default: OS keyring; file fallback only when explicitly opted in.
pub struct DesktopSecretStore {
    #[cfg(all(
        feature = "desktop",
        any(target_os = "linux", target_os = "macos", target_os = "windows")
    ))]
    keyring: Box<dyn SecretStore>,
    file: FileSecretStore,
    fallback: SecretFallback,
}

impl DesktopSecretStore {
    /// Keyring-only store (no silent plaintext fallback).
    pub fn new(service: impl Into<String>) -> Self {
        Self::with_policy(service, SecretFallback::Deny)
    }

    /// Explicit dev/headless opt-in: allow file fallback when keyring fails.
    pub fn with_file_fallback(service: impl Into<String>) -> Self {
        Self::with_policy(service, SecretFallback::FileForDev)
    }

    pub fn with_policy(service: impl Into<String>, fallback: SecretFallback) -> Self {
        let service = service.into();
        let file = FileSecretStore::new(FileSecretStore::default_location());
        #[cfg(not(all(
            feature = "desktop",
            any(target_os = "linux", target_os = "macos", target_os = "windows")
        )))]
        let _ = service;
        Self {
            #[cfg(all(
                feature = "desktop",
                any(target_os = "linux", target_os = "macos", target_os = "windows")
            ))]
            keyring: Box::new(KeyringSecretStore::new(service)),
            file,
            fallback,
        }
    }

    pub fn fallback_policy(&self) -> SecretFallback {
        self.fallback
    }

    #[cfg(test)]
    pub(super) fn with_components(
        keyring: Box<dyn SecretStore>,
        root: impl Into<PathBuf>,
        fallback: SecretFallback,
    ) -> Self {
        Self {
            keyring,
            file: FileSecretStore::new(root),
            fallback,
        }
    }

    fn allow_file_fallback(&self) -> bool {
        self.fallback == SecretFallback::FileForDev
    }
}

impl Default for DesktopSecretStore {
    fn default() -> Self {
        Self::new("fastchat-rune")
    }
}

#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
impl SecretStore for DesktopSecretStore {
    fn get(&self, key: &str) -> Result<Option<String>, PlatformError> {
        match self.keyring.get(key) {
            Ok(Some(value)) => Ok(Some(value)),
            Ok(None) => {
                if self.allow_file_fallback() {
                    self.file.get(key)
                } else {
                    Ok(None)
                }
            }
            Err(err) if self.allow_file_fallback() => {
                // Explicit dev opt-in: try the file, but surface if both fail.
                match self.file.get(key) {
                    Ok(value) => Ok(value),
                    Err(_) => Err(err),
                }
            }
            Err(err) => Err(err),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), PlatformError> {
        match self.keyring.set(key, value) {
            Ok(()) => {
                // Keep the file fallback from holding a stale secret.
                let _ = self.file.delete(key);
                Ok(())
            }
            Err(err) if self.allow_file_fallback() => self.file.set(key, value).map_err(|_| err),
            Err(err) => Err(err),
        }
    }

    fn delete(&self, key: &str) -> Result<(), PlatformError> {
        let keyring_res = self.keyring.delete(key);
        let file_res = self.file.delete(key);
        // Never report success if the keyring entry could not be removed.
        keyring_res?;
        file_res
    }
}

#[cfg(not(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
)))]
impl SecretStore for DesktopSecretStore {
    fn get(&self, key: &str) -> Result<Option<String>, PlatformError> {
        if self.allow_file_fallback() {
            self.file.get(key)
        } else {
            Err(PlatformError::Unsupported("OS keyring"))
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), PlatformError> {
        if self.allow_file_fallback() {
            self.file.set(key, value)
        } else {
            Err(PlatformError::Unsupported("OS keyring"))
        }
    }

    fn delete(&self, key: &str) -> Result<(), PlatformError> {
        if self.allow_file_fallback() {
            self.file.delete(key)
        } else {
            Err(PlatformError::Unsupported("OS keyring"))
        }
    }
}
