use std::fs;
use std::path::PathBuf;
use std::time::{SystemTime, UNIX_EPOCH};

use super::*;
use crate::PlatformError;

struct TempDir(PathBuf);

impl TempDir {
    fn new(name: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "fastchat-platform-{name}-{}-{nanos}",
            std::process::id()
        ));
        fs::create_dir_all(&path).unwrap();
        Self(path)
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

#[test]
fn memory_secret_store_round_trip() {
    let store = MemorySecretStore::new();
    assert_eq!(store.get("k").unwrap(), None);
    store.set("k", "v").unwrap();
    assert_eq!(store.get("k").unwrap().as_deref(), Some("v"));
    store.delete("k").unwrap();
    assert_eq!(store.get("k").unwrap(), None);
}

#[test]
fn file_secret_store_round_trip_and_validation() {
    let dir = TempDir::new("secrets");
    let store = FileSecretStore::new(&dir.0);
    store.set("session.token", "opaque-token").unwrap();
    assert_eq!(
        store.get("session.token").unwrap().as_deref(),
        Some("opaque-token")
    );
    assert!(store.set("../escape", "x").is_err());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(dir.0.join("session.token.secret")).unwrap();
        assert_eq!(mode.permissions().mode() & 0o777, 0o600);
    }
    store.delete("session.token").unwrap();
    assert_eq!(store.get("session.token").unwrap(), None);
}

#[test]
fn default_location_is_under_app_data_dir() {
    let path = FileSecretStore::default_location();
    assert!(path.ends_with("secrets"));
    assert!(path.to_string_lossy().contains("fastchat-rune"));
}

#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
struct FailingKeyring;

#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
impl SecretStore for FailingKeyring {
    fn get(&self, _key: &str) -> Result<Option<String>, PlatformError> {
        Err(PlatformError::PermissionDenied("keyring locked"))
    }
    fn set(&self, _key: &str, _value: &str) -> Result<(), PlatformError> {
        Err(PlatformError::PermissionDenied("keyring locked"))
    }
    fn delete(&self, _key: &str) -> Result<(), PlatformError> {
        Err(PlatformError::PermissionDenied("keyring locked"))
    }
}

#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
#[test]
fn desktop_secret_store_does_not_silently_fall_back_to_plaintext() {
    let dir = TempDir::new("desktop-deny");
    let store =
        DesktopSecretStore::with_components(Box::new(FailingKeyring), &dir.0, SecretFallback::Deny);
    assert!(matches!(
        store.get("k"),
        Err(PlatformError::PermissionDenied(_))
    ));
    assert!(matches!(
        store.set("k", "secret"),
        Err(PlatformError::PermissionDenied(_))
    ));
    assert!(matches!(
        store.delete("k"),
        Err(PlatformError::PermissionDenied(_))
    ));
    // Nothing was persisted to the plaintext file.
    let file = FileSecretStore::new(&dir.0);
    assert_eq!(file.get("k").unwrap(), None);
}

#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
#[test]
fn desktop_secret_store_explicit_dev_fallback_and_delete_propagation() {
    let dir = TempDir::new("desktop-dev");
    let store = DesktopSecretStore::with_components(
        Box::new(FailingKeyring),
        &dir.0,
        SecretFallback::FileForDev,
    );
    assert_eq!(store.fallback_policy(), SecretFallback::FileForDev);
    store.set("k", "secret").unwrap();
    assert_eq!(store.get("k").unwrap().as_deref(), Some("secret"));
    // Delete still reports the keyring failure instead of lying.
    assert!(matches!(
        store.delete("k"),
        Err(PlatformError::PermissionDenied(_))
    ));
}
