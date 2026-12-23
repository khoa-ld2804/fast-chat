//! File picker dialog + dropped-file normalization.

use std::path::{Path, PathBuf};

use crate::PlatformError;

/// File selected in a dialog or dropped onto the composer.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PickedFile {
    pub path: PathBuf,
    pub display_name: String,
    pub size_bytes: Option<u64>,
    pub content_type: Option<String>,
}

impl PickedFile {
    /// Build metadata from a local path (used by picker and OS drop adapters).
    pub fn from_path(path: impl Into<PathBuf>) -> Self {
        let path = path.into();
        let display_name = path
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.to_string_lossy().into_owned());
        let size_bytes = std::fs::metadata(&path).ok().map(|m| m.len());
        let content_type = guess_content_type(&path).map(str::to_owned);
        Self {
            path,
            display_name,
            size_bytes,
            content_type,
        }
    }

    /// Normalize a list of picked or dropped paths.
    pub fn from_paths<I, P>(paths: I) -> Vec<Self>
    where
        I: IntoIterator<Item = P>,
        P: Into<PathBuf>,
    {
        paths.into_iter().map(Self::from_path).collect()
    }
}

/// Best-effort MIME type from file extension (no OS MIME database dependency).
pub fn guess_content_type(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_string_lossy().to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "svg" => "image/svg+xml",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain",
        "json" => "application/json",
        "zip" => "application/zip",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        "mp3" => "audio/mpeg",
        "wav" => "audio/wav",
        _ => return None,
    })
}

/// Native OS file-open dialog.
pub trait FilePicker: Send + Sync {
    /// Synchronously pick one or more files (UI hosts call off the paint path).
    fn pick_files(&self, multiple: bool) -> Result<Vec<PickedFile>, PlatformError>;
}

/// Stub for targets without an integrated picker bridge.
#[derive(Debug, Default)]
pub struct StubFilePicker;

impl FilePicker for StubFilePicker {
    fn pick_files(&self, _multiple: bool) -> Result<Vec<PickedFile>, PlatformError> {
        Err(PlatformError::Unsupported("file picker"))
    }
}

/// Desktop file dialog via `rfd` (XDG portal on Linux, AppKit on macOS,
/// Win32 on Windows when the desktop feature is compiled).
#[derive(Debug, Default)]
pub struct RfdFilePicker;

impl FilePicker for RfdFilePicker {
    fn pick_files(&self, multiple: bool) -> Result<Vec<PickedFile>, PlatformError> {
        #[cfg(all(
            feature = "desktop",
            any(target_os = "linux", target_os = "macos", target_os = "windows")
        ))]
        {
            let dialog = rfd::FileDialog::new().set_title("Attach files");
            let picked = if multiple {
                dialog.pick_files()
            } else {
                dialog.pick_file().map(|p| vec![p])
            };
            Ok(PickedFile::from_paths(picked.unwrap_or_default()))
        }
        #[cfg(not(all(
            feature = "desktop",
            any(target_os = "linux", target_os = "macos", target_os = "windows")
        )))]
        {
            let _ = multiple;
            Err(PlatformError::Unsupported("file picker"))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_paths_and_guesses_mime() {
        let file = PickedFile::from_path("/tmp/example/design.png");
        assert_eq!(file.display_name, "design.png");
        assert_eq!(file.content_type.as_deref(), Some("image/png"));
        assert_eq!(
            PickedFile::from_paths(["/tmp/a.md", "/tmp/b.bin"])
                .iter()
                .map(|f| f.content_type.as_deref())
                .collect::<Vec<_>>(),
            vec![Some("text/plain"), None]
        );
    }
}
