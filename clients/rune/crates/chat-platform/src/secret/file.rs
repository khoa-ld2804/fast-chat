use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use crate::PlatformError;

use super::memory::SecretStore;

/// File-backed secret store for dev/headless environments without an OS
/// secret service. Writes user-only (0600) files under the app data dir.
pub struct FileSecretStore {
    root: PathBuf,
}

impl FileSecretStore {
    pub fn new(root: impl Into<PathBuf>) -> Self {
        Self { root: root.into() }
    }

    /// Platform application-data location:
    /// - Linux/other Unix: `$XDG_DATA_HOME/fastchat-rune/secrets` or
    ///   `$HOME/.local/share/fastchat-rune/secrets`.
    /// - macOS: `$HOME/Library/Application Support/fastchat-rune/secrets`.
    /// - Windows: `%LOCALAPPDATA%\fastchat-rune\secrets` (fallback `%APPDATA%`).
    /// - Mobile/other: temp dir (fallback only; real secrets use OS store).
    pub fn default_location() -> PathBuf {
        #[cfg(target_os = "macos")]
        {
            if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
                return PathBuf::from(home)
                    .join("Library")
                    .join("Application Support")
                    .join("fastchat-rune")
                    .join("secrets");
            }
        }
        #[cfg(target_os = "windows")]
        {
            if let Some(base) = std::env::var_os("LOCALAPPDATA")
                .filter(|v| !v.is_empty())
                .or_else(|| std::env::var_os("APPDATA").filter(|v| !v.is_empty()))
            {
                return PathBuf::from(base).join("fastchat-rune").join("secrets");
            }
        }
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
            PathBuf::from(xdg).join("fastchat-rune").join("secrets")
        } else if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("fastchat-rune")
                .join("secrets")
        } else {
            std::env::temp_dir().join("fastchat-rune").join("secrets")
        }
    }

    fn path_for(&self, key: &str) -> Result<PathBuf, PlatformError> {
        if key.is_empty()
            || !key
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        {
            return Err(PlatformError::InvalidInput(format!(
                "invalid secret key {key:?}"
            )));
        }
        Ok(self.root.join(format!("{key}.secret")))
    }

    fn ensure_root(&self) -> Result<(), PlatformError> {
        fs::create_dir_all(&self.root)?;
        restrict_dir(&self.root)?;
        Ok(())
    }
}

#[cfg(unix)]
fn restrict_dir(path: &Path) -> Result<(), PlatformError> {
    use std::os::unix::fs::PermissionsExt;
    fs::set_permissions(path, fs::Permissions::from_mode(0o700))?;
    Ok(())
}

#[cfg(not(unix))]
fn restrict_dir(_path: &Path) -> Result<(), PlatformError> {
    Ok(())
}

impl SecretStore for FileSecretStore {
    fn get(&self, key: &str) -> Result<Option<String>, PlatformError> {
        let path = self.path_for(key)?;
        match fs::read_to_string(&path) {
            Ok(value) => Ok(Some(value)),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.into()),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), PlatformError> {
        self.ensure_root()?;
        let path = self.path_for(key)?;
        let tmp = path.with_extension("tmp");
        let mut options = fs::OpenOptions::new();
        options.write(true).create(true).truncate(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let mut file = options.open(&tmp)?;
        file.write_all(value.as_bytes())?;
        file.sync_all()?;
        drop(file);
        fs::rename(&tmp, &path)?;
        Ok(())
    }

    fn delete(&self, key: &str) -> Result<(), PlatformError> {
        let path = self.path_for(key)?;
        match fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.into()),
        }
    }
}
