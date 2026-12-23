//! Persisted settings envelope and memory/file storage backends.

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

use super::settings::SettingsState;
use crate::appearance::AppearancePreferences;
use crate::error::SettingsError;
use crate::push::{PushPermission, PushRegistration};
use crate::settings::RuntimeSettings;
use crate::theme::{PaletteId, ThemeMode};

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

pub trait SettingsStorage: Send + Sync {
    fn load(&self) -> Result<Option<String>, SettingsError>;
    fn save(&self, json: &str) -> Result<(), SettingsError>;
    /// Move a corrupt persisted file aside (best effort) so it is not lost.
    fn quarantine(&self) -> Result<Option<PathBuf>, SettingsError> {
        Ok(None)
    }
}

/// In-memory store for tests and fallback.
#[derive(Debug, Default)]
pub struct MemorySettingsStorage {
    value: Mutex<Option<String>>,
}

impl MemorySettingsStorage {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn snapshot(&self) -> Option<String> {
        self.value.lock().ok().and_then(|v| v.clone())
    }
}

impl SettingsStorage for MemorySettingsStorage {
    fn load(&self) -> Result<Option<String>, SettingsError> {
        Ok(self.snapshot())
    }

    fn save(&self, json: &str) -> Result<(), SettingsError> {
        *self
            .value
            .lock()
            .map_err(|_| SettingsError::Storage("settings lock poisoned".into()))? =
            Some(json.to_owned());
        Ok(())
    }
}

/// JSON file store (e.g. `~/.local/share/fastchat/settings.json`).
#[derive(Debug, Clone)]
pub struct FileSettingsStorage {
    pub path: PathBuf,
}

impl FileSettingsStorage {
    pub fn new(path: impl Into<PathBuf>) -> Self {
        Self { path: path.into() }
    }
}

impl SettingsStorage for FileSettingsStorage {
    fn load(&self) -> Result<Option<String>, SettingsError> {
        match fs::read_to_string(&self.path) {
            Ok(contents) => Ok(Some(contents)),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(err) => Err(SettingsError::Storage(err.to_string())),
        }
    }

    fn save(&self, json: &str) -> Result<(), SettingsError> {
        let parent = self
            .path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from("."));
        fs::create_dir_all(&parent).map_err(|err| SettingsError::Storage(err.to_string()))?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&parent, fs::Permissions::from_mode(0o700));
        }
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let tmp_path = parent.join(format!(
            ".{}.tmp-{}-{stamp}",
            self.path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("settings"),
            std::process::id()
        ));
        let write_result = (|| -> std::io::Result<()> {
            let mut opts = fs::OpenOptions::new();
            opts.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let mut file = opts.open(&tmp_path)?;
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                file.set_permissions(fs::Permissions::from_mode(0o600))?;
            }
            file.write_all(json.as_bytes())?;
            file.sync_all()?;
            fs::rename(&tmp_path, &self.path)?;
            if let Ok(dir) = fs::File::open(&parent) {
                let _ = dir.sync_all();
            }
            Ok(())
        })();
        if let Err(err) = write_result {
            let _ = fs::remove_file(&tmp_path);
            return Err(SettingsError::Storage(err.to_string()));
        }
        Ok(())
    }

    fn quarantine(&self) -> Result<Option<PathBuf>, SettingsError> {
        if !self.path.exists() {
            return Ok(None);
        }
        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let backup = self.path.with_extension(format!("corrupt-{stamp}.json"));
        fs::rename(&self.path, &backup).map_err(|err| SettingsError::Storage(err.to_string()))?;
        Ok(Some(backup))
    }
}

/// Current persisted schema version (2: Notebook-light defaults + redacted
/// push payload state).
pub const SETTINGS_SCHEMA_VERSION: u32 = 2;

/// Persisted envelope: runtime settings + appearance preferences + push token.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedSettings {
    #[serde(default)]
    pub schema_version: u32,
    #[serde(default)]
    pub settings: RuntimeSettings,
    #[serde(default)]
    pub appearance: AppearancePreferences,
    #[serde(default)]
    pub push_registration: Option<PushRegistration>,
    #[serde(default)]
    pub push_permission: PushPermission,
}

impl From<&SettingsState> for PersistedSettings {
    fn from(state: &SettingsState) -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            settings: state.runtime.clone(),
            appearance: state.appearance.clone(),
            push_registration: state.push.registered.clone(),
            push_permission: state.push.permission,
        }
    }
}

impl PersistedSettings {
    fn fresh() -> Self {
        Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            settings: RuntimeSettings::default(),
            appearance: AppearancePreferences::default(),
            push_registration: None,
            push_permission: PushPermission::Default,
        }
    }

    /// Lossy decode kept for callers that explicitly accept defaults.
    pub fn decode(json: Option<&str>) -> Self {
        Self::decode_checked(json).unwrap_or_else(|_| Self::fresh())
    }

    /// Strict decode: malformed JSON is an error (controller quarantines the
    /// file and surfaces the failure instead of silently dropping data).
    pub fn decode_checked(json: Option<&str>) -> Result<Self, SettingsError> {
        let Some(json) = json else {
            return Ok(Self::fresh());
        };
        let value: serde_json::Value = serde_json::from_str(json)
            .map_err(|err| SettingsError::Storage(format!("corrupt settings JSON: {err}")))?;
        let Some(obj) = value.as_object() else {
            return Err(SettingsError::Storage(
                "corrupt settings JSON: expected an object".into(),
            ));
        };
        let version = obj
            .get("schemaVersion")
            .or_else(|| obj.get("schema_version"))
            .and_then(|v| v.as_u64())
            .unwrap_or(0) as u32;
        if version > SETTINGS_SCHEMA_VERSION {
            return Err(SettingsError::Storage(format!(
                "settings schema version {version} is newer than supported {SETTINGS_SCHEMA_VERSION}"
            )));
        }
        let settings = RuntimeSettings::normalize(value.get("settings"));
        let mut appearance = AppearancePreferences::normalize(value.get("appearance"));
        // v0/v1 stored the old Discord-dark default. Migrate only the exact
        // legacy default; explicitly chosen non-default settings are kept.
        if version < 2 {
            let mut legacy_default = AppearancePreferences::default();
            legacy_default.palette = PaletteId::Discord;
            legacy_default.theme_mode = ThemeMode::Dark;
            if appearance == legacy_default {
                appearance = AppearancePreferences::default();
            }
        }
        let push_registration = value
            .get("pushRegistration")
            .or_else(|| value.get("push_registration"))
            .and_then(|raw| serde_json::from_value(raw.clone()).ok())
            .filter(|registration: &PushRegistration| registration.validate().is_ok());
        let push_permission = obj
            .get("pushPermission")
            .and_then(|v| serde_json::from_value(v.clone()).ok())
            .unwrap_or(PushPermission::Default);
        Ok(Self {
            schema_version: SETTINGS_SCHEMA_VERSION,
            settings,
            appearance,
            push_registration,
            push_permission,
        })
    }

    pub fn encode(&self) -> String {
        serde_json::to_string(self).unwrap_or_else(|_| "{}".into())
    }
}

pub(super) fn restore_into_state(state: &mut SettingsState, stored: PersistedSettings) {
    state.runtime = stored.settings;
    state.appearance = stored.appearance;
    if let Some(registration) = stored.push_registration {
        state.push.registered = Some(registration);
    }
    state.push.permission = stored.push_permission;
    // Reconcile old/partial persisted state: an active token implies permission
    // was granted even if the permission field was not stored.
    if state.push.registered.is_some() && state.push.permission == PushPermission::Default {
        state.push.permission = PushPermission::Granted;
    }
}
