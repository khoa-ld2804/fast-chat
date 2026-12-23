//! Single-instance guard (focus existing window instead of spawning a second).

use crate::PlatformError;

/// Held for the lifetime of the process; dropping releases the lock.
pub trait SingleInstanceGuard {
    fn is_primary(&self) -> bool;
}

/// Always-primary stub for targets without OS lock integration.
#[derive(Debug, Default)]
pub struct StubSingleInstance;

impl SingleInstanceGuard for StubSingleInstance {
    fn is_primary(&self) -> bool {
        true
    }
}

#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
struct NativeSingleInstance {
    inner: single_instance::SingleInstance,
}

#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
impl SingleInstanceGuard for NativeSingleInstance {
    fn is_primary(&self) -> bool {
        self.inner.is_single()
    }
}

fn validate_app_id(app_id: &str) -> Result<(), PlatformError> {
    if app_id.is_empty()
        || app_id.len() > 128
        || !app_id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    {
        return Err(PlatformError::InvalidInput(
            "single-instance app id must be 1-128 chars of [A-Za-z0-9_-]".into(),
        ));
    }
    Ok(())
}

/// User-owned, 0700 directory for the macOS lock file (not shared /tmp).
#[cfg(target_os = "macos")]
fn macos_lock_path(app_id: &str) -> Result<std::path::PathBuf, PlatformError> {
    use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt, PermissionsExt};
    let home = std::env::var_os("HOME")
        .filter(|v| !v.is_empty())
        .map(std::path::PathBuf::from)
        .ok_or_else(|| PlatformError::Storage("HOME is not set".into()))?;
    let dir = home
        .join("Library")
        .join("Application Support")
        .join("fastchat-rune");
    let mut builder = std::fs::DirBuilder::new();
    builder.recursive(true).mode(0o700);
    builder.create(&dir)?;
    let dir_meta = std::fs::symlink_metadata(&dir)?;
    if !dir_meta.file_type().is_dir() || dir_meta.permissions().mode() & 0o077 != 0 {
        return Err(PlatformError::Storage(
            "lock directory is not a private user-only directory".into(),
        ));
    }
    let path = dir.join(format!("{app_id}.lock"));
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true).mode(0o600);
    match options.open(&path) {
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => {
            let meta = std::fs::symlink_metadata(&path)?;
            if !meta.file_type().is_file() || meta.permissions().mode() & 0o077 != 0 {
                return Err(PlatformError::Storage(
                    "lock file is not a private regular file".into(),
                ));
            }
        }
        Err(e) => return Err(e.into()),
    }
    Ok(path)
}

/// Acquire the per-user single-instance lock.
///
/// Desktop targets use the `single-instance` crate: an abstract Unix socket on
/// Linux, a named mutex on Windows, and a `flock`ed lock file in a private
/// user-owned directory on macOS. Other targets (mobile, or builds without the
/// `desktop` feature) return the stub.
pub fn acquire_single_instance(
    app_id: &str,
) -> Result<Box<dyn SingleInstanceGuard>, PlatformError> {
    validate_app_id(app_id)?;
    #[cfg(all(
        feature = "desktop",
        any(target_os = "linux", target_os = "macos", target_os = "windows")
    ))]
    {
        #[cfg(target_os = "macos")]
        let lock_name = macos_lock_path(app_id)?.to_string_lossy().into_owned();
        #[cfg(not(target_os = "macos"))]
        let lock_name = app_id.to_owned();

        let inner = single_instance::SingleInstance::new(&lock_name)
            .map_err(|e| PlatformError::Storage(e.to_string()))?;
        Ok(Box::new(NativeSingleInstance { inner }))
    }
    #[cfg(not(all(
        feature = "desktop",
        any(target_os = "linux", target_os = "macos", target_os = "windows")
    )))]
    {
        Ok(Box::new(StubSingleInstance))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stub_is_primary() {
        assert!(StubSingleInstance.is_primary());
    }

    #[cfg(all(
        feature = "desktop",
        any(target_os = "linux", target_os = "macos", target_os = "windows")
    ))]
    #[test]
    fn rejects_unsanitized_app_id() {
        assert!(matches!(
            acquire_single_instance("../escape"),
            Err(PlatformError::InvalidInput(_))
        ));
        assert!(matches!(
            acquire_single_instance("a/b"),
            Err(PlatformError::InvalidInput(_))
        ));
        assert!(matches!(
            acquire_single_instance(""),
            Err(PlatformError::InvalidInput(_))
        ));
    }

    #[test]
    fn native_lock_releases_on_drop() {
        let id = format!("fastchat-rune-test-{}", std::process::id());
        let first = acquire_single_instance(&id).unwrap();
        assert!(first.is_primary());
        let second = acquire_single_instance(&id).unwrap();
        assert!(!second.is_primary());
        drop(second);
        drop(first);
        let third = acquire_single_instance(&id).unwrap();
        assert!(third.is_primary());
        drop(third);
        #[cfg(target_os = "macos")]
        let _ = std::fs::remove_file(format!(
            "{}/fastchat-rune-{id}.lock",
            std::env::temp_dir().display()
        ));
    }
}
