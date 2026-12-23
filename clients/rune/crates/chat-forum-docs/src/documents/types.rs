//! Document domain types, limits and validation.
//!
//! Contract: `proto/chat/v1/chat.proto` DocumentService (DOCUMENT rooms only,
//! single long-form Markdown page per room) + `docs/10-limits-and-errors.md`
//! §3.9. Optimistic concurrency: `base_revision` must equal server revision.

use prost_types::Timestamp;

use crate::error::{DomainError, DomainResult};
use crate::validation::{code_point_len, has_invalid_control};

pub const DOCUMENT_TITLE_CODE_POINTS_LIMIT: usize = 160;
pub const DOCUMENT_BODY_BYTES_LIMIT: usize = 100_000;
pub const DOCUMENT_UNTITLED: &str = "Untitled document";
/// Server `page_size` bounds for `RoomService.ListRooms`.
pub const ROOM_LIST_MAX_PAGE_SIZE: u32 = 200;

#[derive(Debug, Clone, PartialEq)]
pub struct DocumentRecord {
    pub room_id: String,
    pub title: String,
    pub body_markdown: String,
    /// Monotonic, starts at 1, increments by 1 per applied save.
    pub revision: i64,
    pub updated_by: String,
    pub updated_at: Option<Timestamp>,
    pub created_at: Option<Timestamp>,
}

impl From<chat_proto::v1::Document> for DocumentRecord {
    fn from(value: chat_proto::v1::Document) -> Self {
        Self {
            room_id: value.room_id,
            title: value.title,
            body_markdown: value.body_markdown,
            revision: value.revision,
            updated_by: value.updated_by,
            updated_at: value.updated_at,
            created_at: value.created_at,
        }
    }
}

impl From<DocumentRecord> for chat_proto::v1::Document {
    fn from(value: DocumentRecord) -> Self {
        Self {
            room_id: value.room_id,
            title: value.title,
            body_markdown: value.body_markdown,
            revision: value.revision,
            updated_by: value.updated_by,
            updated_at: value.updated_at,
            created_at: value.created_at,
        }
    }
}

impl DocumentRecord {
    pub fn display_title(&self) -> String {
        display_document_title(&self.title)
    }
}

pub fn display_document_title(title: &str) -> String {
    if title.trim().is_empty() {
        DOCUMENT_UNTITLED.to_owned()
    } else {
        title.to_owned()
    }
}

// ---------- Validation (`docs/10` §3.9) ----------

/// Title: 0–160 code points, empty allowed, no NUL/C0 controls or newlines.
pub fn validate_document_title(raw: &str) -> DomainResult<()> {
    if has_invalid_control(raw, false) {
        return Err(DomainError::invalid("document_title_invalid").with_field("title"));
    }
    if code_point_len(raw) > DOCUMENT_TITLE_CODE_POINTS_LIMIT {
        return Err(DomainError::invalid("document_title_too_long")
            .with_field("title")
            .with_limit(DOCUMENT_TITLE_CODE_POINTS_LIMIT as u64));
    }
    Ok(())
}

/// Body: 0–100,000 UTF-8 bytes, controls except `\n`/`\t` rejected.
pub fn validate_document_body(raw: &str) -> DomainResult<()> {
    if has_invalid_control(raw, true) {
        return Err(DomainError::invalid("document_body_invalid").with_field("body_markdown"));
    }
    if raw.len() > DOCUMENT_BODY_BYTES_LIMIT {
        return Err(DomainError::invalid("document_body_too_long")
            .with_field("body_markdown")
            .with_limit(DOCUMENT_BODY_BYTES_LIMIT as u64));
    }
    Ok(())
}

/// `base_revision` must be a positive safe integer equal to current revision.
pub fn validate_base_revision(current_revision: i64, base_revision: i64) -> DomainResult<()> {
    if base_revision < 1 {
        return Err(DomainError::invalid("invalid_revision").with_field("base_revision"));
    }
    if base_revision != current_revision {
        return Err(DomainError::failed_precondition("conflict")
            .with_field("base_revision")
            .with_current_revision(current_revision)
            .with_retryable(false));
    }
    Ok(())
}

/// Full client-side UpdateDocument input validation.
pub fn validate_document_update(
    room_id: &str,
    base_revision: i64,
    title: &str,
    body_markdown: &str,
) -> DomainResult<()> {
    if room_id.trim().is_empty() {
        return Err(DomainError::invalid("room_id_required").with_field("room_id"));
    }
    if base_revision < 1 {
        return Err(DomainError::invalid("invalid_revision").with_field("base_revision"));
    }
    validate_document_title(title)?;
    validate_document_body(body_markdown)?;
    Ok(())
}

/// Images/binaries are not supported in v1 documents; URLs only.
pub fn reject_binary_attachment() -> DomainError {
    DomainError::invalid("unsupported_value").with_field("attachments")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::error::ErrorCode;

    #[test]
    fn title_rules() {
        assert!(validate_document_title("").is_ok());
        assert!(validate_document_title(&"é".repeat(160)).is_ok());
        assert_eq!(
            validate_document_title(&"a".repeat(161))
                .unwrap_err()
                .reason,
            "document_title_too_long"
        );
        assert_eq!(
            validate_document_title("line\nbreak").unwrap_err().reason,
            "document_title_invalid"
        );
        assert_eq!(display_document_title(""), DOCUMENT_UNTITLED);
        assert_eq!(display_document_title("Plan"), "Plan");
    }

    #[test]
    fn body_rules() {
        assert!(validate_document_body("").is_ok());
        assert!(validate_document_body(&"x".repeat(DOCUMENT_BODY_BYTES_LIMIT)).is_ok());
        let err = validate_document_body(&"x".repeat(DOCUMENT_BODY_BYTES_LIMIT + 1)).unwrap_err();
        assert_eq!(err.reason, "document_body_too_long");
        assert_eq!(err.limit, Some(100_000));
        assert_eq!(
            validate_document_body("bad\u{0}").unwrap_err().reason,
            "document_body_invalid"
        );
    }

    #[test]
    fn revision_conflict_shape() {
        assert!(validate_base_revision(3, 3).is_ok());
        let stale = validate_base_revision(4, 3).unwrap_err();
        assert_eq!(stale.code, ErrorCode::FailedPrecondition);
        assert_eq!(stale.reason, "conflict");
        assert_eq!(stale.field.as_deref(), Some("base_revision"));
        assert_eq!(stale.current_revision, Some(4));
        assert!(!stale.retryable);
        assert_eq!(
            validate_base_revision(4, 0).unwrap_err().reason,
            "invalid_revision"
        );
        assert_eq!(
            validate_document_update("room-1", 2, "Doc", "hello")
                .err()
                .is_none(),
            true
        );
        assert!(validate_document_update("", 2, "Doc", "hello").is_err());
        assert_eq!(reject_binary_attachment().reason, "unsupported_value");
    }
}
