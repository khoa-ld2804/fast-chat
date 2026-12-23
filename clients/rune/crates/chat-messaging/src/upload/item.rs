use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use chat_core::proto;

use crate::limits::{normalize_content_type, validate_upload};

use super::types::UploadStage;

/// Local extension -> MIME guess matching the attachment allowlist (covers
/// audio types that `chat_platform::PickedFile` does not map).
fn guess_content_type(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_string_lossy().to_ascii_lowercase();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "avif" => "image/avif",
        "ogg" | "oga" => "audio/ogg",
        "mp3" => "audio/mpeg",
        "m4a" | "mp4" => "audio/mp4",
        "weba" | "webm" => "audio/webm",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain",
        _ => "application/octet-stream",
    };
    Some(mime.to_owned())
}

/// One attachment chip in the composer / upload queue.
#[derive(Debug, Clone, PartialEq)]
pub struct UploadItem {
    pub local_id: String,
    pub room_id: String,
    pub path: PathBuf,
    pub filename: String,
    pub content_type: String,
    pub size: u64,
    pub stage: UploadStage,
    pub uploaded_bytes: u64,
    pub attachment_id: Option<String>,
    pub upload_url: Option<String>,
    pub upload_method: String,
    pub upload_headers: BTreeMap<String, String>,
    pub expires_at_ms: i64,
    pub attachment: Option<proto::Attachment>,
    pub error: Option<String>,
    pub error_code: Option<String>,
    pub retryable: bool,
    pub attempts: u32,
}

impl UploadItem {
    /// Build a validated upload item from local metadata.
    pub fn new(
        local_id: impl Into<String>,
        room_id: impl Into<String>,
        path: impl Into<PathBuf>,
        filename: impl Into<String>,
        raw_content_type: Option<&str>,
        size: u64,
    ) -> Result<Self, &'static str> {
        let filename = filename.into();
        let content_type = normalize_content_type(raw_content_type);
        validate_upload(&filename, &content_type, size)?;
        Ok(Self {
            local_id: local_id.into(),
            room_id: room_id.into(),
            path: path.into(),
            filename,
            content_type,
            size,
            stage: UploadStage::Pending,
            uploaded_bytes: 0,
            attachment_id: None,
            upload_url: None,
            upload_method: "PUT".into(),
            upload_headers: BTreeMap::new(),
            expires_at_ms: 0,
            attachment: None,
            error: None,
            error_code: None,
            retryable: false,
            attempts: 0,
        })
    }

    /// Build from a platform `PickedFile` (path + metadata).
    pub fn from_picked(
        local_id: impl Into<String>,
        room_id: impl Into<String>,
        picked: &chat_platform::PickedFile,
    ) -> Result<Self, &'static str> {
        let metadata_size = std::fs::metadata(&picked.path).ok().map(|m| m.len());
        let size = picked.size_bytes.or(metadata_size).unwrap_or(0);
        let content_type = picked
            .content_type
            .as_deref()
            .map(str::to_owned)
            .or_else(|| guess_content_type(&picked.path));
        Self::new(
            local_id,
            room_id,
            picked.path.clone(),
            picked.display_name.clone(),
            content_type.as_deref(),
            size,
        )
    }

    pub fn progress(&self) -> f32 {
        match self.stage {
            UploadStage::Ready => 1.0,
            UploadStage::Uploading | UploadStage::Completing => {
                if self.size == 0 {
                    0.0
                } else {
                    (self.uploaded_bytes as f32 / self.size as f32).clamp(0.0, 1.0)
                }
            }
            _ => 0.0,
        }
    }

    pub fn is_active(&self) -> bool {
        matches!(self.stage, UploadStage::Uploading | UploadStage::Completing)
    }

    pub fn can_retry(&self) -> bool {
        self.stage == UploadStage::Canceled || (self.stage == UploadStage::Failed && self.retryable)
    }

    /// Begin (or retry) from `CreateUpload`. Invalid states return false.
    pub fn start(&mut self) -> bool {
        if !matches!(
            self.stage,
            UploadStage::Pending | UploadStage::Failed | UploadStage::Canceled
        ) {
            return false;
        }
        if self.stage == UploadStage::Failed && !self.retryable {
            return false;
        }
        self.stage = UploadStage::Uploading;
        self.uploaded_bytes = 0;
        self.attempts = self.attempts.saturating_add(1);
        self.attachment_id = None;
        self.upload_url = None;
        self.upload_headers.clear();
        self.expires_at_ms = 0;
        self.attachment = None;
        self.error = None;
        self.error_code = None;
        self.retryable = false;
        true
    }

    pub fn set_presigned(
        &mut self,
        attachment_id: impl Into<String>,
        upload_url: impl Into<String>,
        method: impl Into<String>,
        headers: BTreeMap<String, String>,
        expires_at_ms: i64,
    ) -> bool {
        if self.stage != UploadStage::Uploading {
            return false;
        }
        self.attachment_id = Some(attachment_id.into());
        self.upload_url = Some(upload_url.into());
        let method = method.into();
        self.upload_method = if method.trim().is_empty() {
            "PUT".into()
        } else {
            method
        };
        self.upload_headers = headers;
        self.expires_at_ms = expires_at_ms;
        true
    }

    pub fn set_progress(&mut self, sent: u64) {
        if self.stage == UploadStage::Uploading {
            self.uploaded_bytes = sent.min(self.size);
        }
    }

    /// Object PUT succeeded; waiting for `CompleteUpload`.
    pub fn put_complete(&mut self) -> bool {
        if self.stage != UploadStage::Uploading {
            return false;
        }
        self.uploaded_bytes = self.size;
        self.stage = UploadStage::Completing;
        true
    }

    /// `CompleteUpload` returned a READY attachment.
    pub fn complete(&mut self, attachment: proto::Attachment) -> bool {
        if !matches!(self.stage, UploadStage::Uploading | UploadStage::Completing) {
            return false;
        }
        self.stage = UploadStage::Ready;
        self.uploaded_bytes = self.size;
        self.error = None;
        self.error_code = None;
        self.retryable = false;
        self.attachment = Some(attachment);
        true
    }

    pub fn fail(&mut self, code: impl Into<String>, message: impl Into<String>, retryable: bool) {
        self.stage = UploadStage::Failed;
        self.error_code = Some(code.into());
        self.error = Some(message.into());
        self.retryable = retryable;
    }

    pub fn cancel(&mut self) {
        if self.is_active() || self.stage == UploadStage::Pending {
            self.stage = UploadStage::Canceled;
            self.error_code = Some("canceled".into());
            self.error = Some("Upload canceled".into());
            self.retryable = false;
        }
    }
}
