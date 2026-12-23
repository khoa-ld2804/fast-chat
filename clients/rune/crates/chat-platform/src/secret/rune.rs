#[cfg(any(target_os = "android", target_os = "ios"))]
use crate::PlatformError;

#[cfg(any(target_os = "android", target_os = "ios"))]
use super::memory::SecretStore;

/// Mobile OS secret store backed by Rune's credential bridge: Android
/// Keystore (AES-256-GCM key + app-private SharedPreferences) and iOS Keychain.
#[cfg(any(target_os = "android", target_os = "ios"))]
pub struct RuneSecretStore {
    service: String,
    credentials: rune::credentials::Credentials,
}

#[cfg(any(target_os = "android", target_os = "ios"))]
impl RuneSecretStore {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
            credentials: rune::credentials::Credentials::system(),
        }
    }

    fn map_error(err: rune::credentials::CredentialError) -> PlatformError {
        use rune::credentials::CredentialError;
        match err {
            CredentialError::Unsupported => PlatformError::Unsupported("secret store"),
            CredentialError::Denied => PlatformError::PermissionDenied("secret keychain"),
            other => PlatformError::Storage(other.to_string()),
        }
    }
}

#[cfg(any(target_os = "android", target_os = "ios"))]
impl SecretStore for RuneSecretStore {
    fn get(&self, key: &str) -> Result<Option<String>, PlatformError> {
        let credential = self
            .credentials
            .read_account(&self.service, key)
            .map_err(Self::map_error)?;
        match credential {
            Some(credential) => String::from_utf8(credential.secret().to_vec())
                .map(Some)
                .map_err(|e| PlatformError::Storage(e.to_string())),
            None => Ok(None),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), PlatformError> {
        self.credentials
            .write_account(&self.service, key, value.as_bytes())
            .map_err(Self::map_error)
    }

    fn delete(&self, key: &str) -> Result<(), PlatformError> {
        self.credentials
            .delete_account(&self.service, key)
            .map(|_| ())
            .map_err(Self::map_error)
    }
}
