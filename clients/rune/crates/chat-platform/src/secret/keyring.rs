use crate::PlatformError;

use super::memory::SecretStore;

/// OS keyring: Keychain on macOS, Credential Manager on Windows via `keyring`;
/// Linux Secret Service through `secret-tool` (libsecret CLI, secret only on stdin)
/// so the binary keeps one windowing/dbus footprint instead of a second zbus stack.
#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
pub struct KeyringSecretStore {
    service: String,
}

#[cfg(all(
    feature = "desktop",
    any(target_os = "linux", target_os = "macos", target_os = "windows")
))]
impl KeyringSecretStore {
    pub fn new(service: impl Into<String>) -> Self {
        Self {
            service: service.into(),
        }
    }
}

#[cfg(all(feature = "desktop", target_os = "linux"))]
impl KeyringSecretStore {
    fn map_status(stderr: &[u8]) -> PlatformError {
        let msg = String::from_utf8_lossy(stderr);
        let lower = msg.to_ascii_lowercase();
        if lower.contains("no such secret")
            || lower.contains("not found")
            || lower.contains("no result")
        {
            PlatformError::Storage("secret-tool: no entry".into())
        } else if lower.contains("locked")
            || lower.contains("denied")
            || lower.contains("dismiss")
            || lower.contains("permission")
        {
            PlatformError::PermissionDenied("secret keyring locked or denied")
        } else {
            let trimmed = msg.trim();
            PlatformError::Storage(if trimmed.is_empty() {
                "secret-tool failed".into()
            } else {
                trimmed.into()
            })
        }
    }

    fn run(
        &self,
        args: &[&str],
        stdin: Option<&str>,
    ) -> Result<std::process::Output, PlatformError> {
        use std::process::{Command, Stdio};
        let mut cmd = Command::new("secret-tool");
        cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
        if stdin.is_some() {
            cmd.stdin(Stdio::piped());
        } else {
            cmd.stdin(Stdio::null());
        }
        let mut child = cmd
            .spawn()
            .map_err(|_| PlatformError::Unsupported("secret-tool (libsecret)"))?;
        if let Some(value) = stdin {
            use std::io::Write;
            child
                .stdin
                .take()
                .ok_or_else(|| PlatformError::Storage("secret-tool stdin unavailable".into()))?
                .write_all(value.as_bytes())
                .map_err(|e| PlatformError::Storage(format!("secret-tool stdin: {e}")))?;
        }
        child
            .wait_with_output()
            .map_err(|e| PlatformError::Storage(format!("secret-tool: {e}")))
    }

    fn attrs<'a>(&'a self, key: &'a str) -> [&'a str; 4] {
        ["service", self.service.as_str(), "username", key]
    }
}

#[cfg(all(feature = "desktop", target_os = "linux"))]
impl SecretStore for KeyringSecretStore {
    fn get(&self, key: &str) -> Result<Option<String>, PlatformError> {
        let a = self.attrs(key);
        let out = self.run(&["lookup", a[0], a[1], a[2], a[3]], None)?;
        if out.status.success() {
            return Ok(Some(
                String::from_utf8_lossy(&out.stdout)
                    .trim_end_matches(['\n', '\r'])
                    .to_owned(),
            ));
        }
        let err = Self::map_status(&out.stderr);
        match err {
            PlatformError::Storage(ref m) if m == "secret-tool: no entry" => Ok(None),
            other => Err(other),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), PlatformError> {
        let a = self.attrs(key);
        let label = format!("fastchat-rune:{}:{}", self.service, key);
        let label_arg = format!("--label={label}");
        let out = self.run(&["store", &label_arg, a[0], a[1], a[2], a[3]], Some(value))?;
        if out.status.success() {
            Ok(())
        } else {
            Err(Self::map_status(&out.stderr))
        }
    }

    fn delete(&self, key: &str) -> Result<(), PlatformError> {
        let a = self.attrs(key);
        let out = self.run(&["clear", a[0], a[1], a[2], a[3]], None)?;
        if out.status.success() {
            return Ok(());
        }
        match Self::map_status(&out.stderr) {
            PlatformError::Storage(ref m) if m == "secret-tool: no entry" => Ok(()),
            other => Err(other),
        }
    }
}

#[cfg(all(feature = "desktop", any(target_os = "macos", target_os = "windows")))]
use keyring as native_keyring;

#[cfg(all(feature = "desktop", any(target_os = "macos", target_os = "windows")))]
impl KeyringSecretStore {
    fn map_error(err: native_keyring::Error) -> PlatformError {
        match err {
            native_keyring::Error::NoStorageAccess(_) => {
                PlatformError::PermissionDenied("secret keyring locked or denied")
            }
            native_keyring::Error::NoDefaultStore => PlatformError::Unsupported("OS keyring"),
            other => PlatformError::Storage(other.to_string()),
        }
    }

    fn entry(&self, key: &str) -> Result<native_keyring::Entry, PlatformError> {
        native_keyring::Entry::new(&self.service, key).map_err(Self::map_error)
    }
}

#[cfg(all(feature = "desktop", any(target_os = "macos", target_os = "windows")))]
impl SecretStore for KeyringSecretStore {
    fn get(&self, key: &str) -> Result<Option<String>, PlatformError> {
        match self.entry(key)?.get_password() {
            Ok(value) => Ok(Some(value)),
            Err(native_keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(Self::map_error(e)),
        }
    }

    fn set(&self, key: &str, value: &str) -> Result<(), PlatformError> {
        self.entry(key)?
            .set_password(value)
            .map_err(Self::map_error)
    }

    fn delete(&self, key: &str) -> Result<(), PlatformError> {
        match self.entry(key)?.delete_credential() {
            Ok(()) | Err(native_keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(Self::map_error(e)),
        }
    }
}
