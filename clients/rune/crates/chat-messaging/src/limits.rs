//! Client-side mirrors of contract limits (`docs/10-limits-and-errors.md`,
//! `proto/chat/v1/chat.proto`, `internal/attachments/service.go`).
//!
//! These validations are UX guards only; the Go core remains authoritative.

use chat_core::proto;

pub const MAX_UPLOAD_BYTES: u64 = 25 * 1024 * 1024;
pub const MAX_MESSAGE_TEXT_BYTES: usize = 16 * 1024;
pub const MAX_ATTACHMENTS_PER_MESSAGE: usize = 10;
pub const MAX_ROOM_NAME_CODE_POINTS: usize = 64;
pub const MAX_ROOM_TOPIC_CODE_POINTS: usize = 256;
pub const MAX_INITIAL_MEMBERS: usize = 100;
pub const MAX_ROOM_MEMBERS: usize = 500;
pub const MAX_FILENAME_BYTES: usize = 255;
pub const MAX_EMOJI_BYTES: usize = 64;
pub const MAX_CLIENT_REQUEST_ID: usize = 64;
pub const MAX_ROOMS_PAGE_SIZE: u32 = 200;
pub const DEFAULT_ROOMS_PAGE_SIZE: u32 = 50;
pub const MAX_HISTORY_LIMIT: u32 = 200;
pub const DEFAULT_HISTORY_LIMIT: u32 = 50;
pub const MAX_CURSOR_BYTES: usize = 512;
pub const TYPING_TTL_MS: i64 = 5_000;
/// Centrifugo presence/typing refresh safety margin used by the controller.
pub const PRESENCE_DEBOUNCE_MS: u64 = 150;
pub const TYPING_SEND_INTERVAL_MS: i64 = 2_800;

/// MIME allowlist enforced by `AttachmentService.CreateUpload`.
/// Order mirrors `internal/attachments/service.go` and web `upload.ts`.
pub const ALLOWED_CONTENT_TYPES: &[&str] = &[
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/webp",
    "image/avif",
    "audio/ogg",
    "audio/mpeg",
    "audio/mp4",
    "audio/webm",
    "application/pdf",
    "text/plain",
    "application/octet-stream",
];

/// Normalize a file MIME type the same way the web client does: lowercase +
/// trim, empty becomes `application/octet-stream`, otherwise pass through
/// unchanged so the backend can reject unsupported values explicitly.
pub fn normalize_content_type(raw: Option<&str>) -> String {
    let trimmed = raw.unwrap_or("").trim().to_ascii_lowercase();
    if trimmed.is_empty() {
        "application/octet-stream".into()
    } else {
        trimmed
    }
}

pub fn is_allowed_content_type(content_type: &str) -> bool {
    ALLOWED_CONTENT_TYPES.contains(&content_type)
}

/// `validFilename` mirror: non-empty, <=255 bytes, not `.`/`..`, no path
/// separators or control characters.
pub fn validate_filename(raw: &str) -> Result<(), &'static str> {
    if raw.is_empty()
        || raw.len() > MAX_FILENAME_BYTES
        || raw == "."
        || raw == ".."
        || raw.contains('/')
        || raw.contains('\\')
        || raw.chars().any(|c| (c as u32) < 0x20 || c == '\u{7f}')
    {
        return Err("invalid_filename");
    }
    Ok(())
}

/// Validate upload metadata before `CreateUpload`. `content_type` must already
/// be normalized via [`normalize_content_type`].
pub fn validate_upload(filename: &str, content_type: &str, size: u64) -> Result<(), &'static str> {
    validate_filename(filename)?;
    if !is_allowed_content_type(content_type) {
        return Err("invalid_content_type");
    }
    if size == 0 {
        return Err("attachment_empty");
    }
    if size > MAX_UPLOAD_BYTES {
        return Err("attachment_too_large");
    }
    Ok(())
}

/// Message text rules: <=16 KiB, no NUL/C0 controls except `\n` and `\t`,
/// text is never rewritten (no trim/NFC).
pub fn validate_message_text(text: &str) -> Result<(), &'static str> {
    if text.len() > MAX_MESSAGE_TEXT_BYTES {
        return Err("text_too_long");
    }
    if text
        .chars()
        .any(|c| ((c as u32) < 0x20 && c != '\n' && c != '\t') || c == '\u{7f}')
    {
        return Err("text_invalid");
    }
    Ok(())
}

/// Text emptiness rule: TEXT needs non-whitespace text and no attachments;
/// media kinds need 1..=10 attachments and may carry optional text.
pub fn validate_message_body(
    kind: proto::MessageKind,
    text: &str,
    attachment_count: usize,
) -> Result<(), &'static str> {
    validate_message_text(text)?;
    match kind {
        proto::MessageKind::Text => {
            if text.trim().is_empty() {
                return Err("text_empty");
            }
            if attachment_count > 0 {
                return Err("attachments_invalid");
            }
        }
        proto::MessageKind::Image | proto::MessageKind::File | proto::MessageKind::Audio => {
            if attachment_count == 0 || attachment_count > MAX_ATTACHMENTS_PER_MESSAGE {
                return Err("attachments_invalid");
            }
        }
        proto::MessageKind::System | proto::MessageKind::Unspecified => {
            return Err("unsupported_value");
        }
    }
    Ok(())
}

/// Choose the wire `MessageKind` for a composer submission with optional
/// ready attachments: no attachments = TEXT, image-only = IMAGE, audio-only =
/// AUDIO, anything else with attachments = FILE.
pub fn infer_message_kind(attachment_content_types: &[&str]) -> proto::MessageKind {
    if attachment_content_types.is_empty() {
        return proto::MessageKind::Text;
    }
    if attachment_content_types
        .iter()
        .all(|ct| ct.starts_with("image/"))
    {
        proto::MessageKind::Image
    } else if attachment_content_types
        .iter()
        .all(|ct| ct.starts_with("audio/"))
    {
        proto::MessageKind::Audio
    } else {
        proto::MessageKind::File
    }
}

pub fn room_name_required(kind: proto::RoomKind) -> bool {
    matches!(kind, proto::RoomKind::Group | proto::RoomKind::Forum)
}

pub const fn room_kind_id(kind: proto::RoomKind) -> i32 {
    kind as i32
}

/// Validate/trim room name (server trims before storing).
pub fn validate_room_name(kind: proto::RoomKind, raw: &str) -> Result<String, &'static str> {
    let name = raw.trim();
    if room_name_required(kind) && name.is_empty() {
        return Err("invalid_room_name");
    }
    if name.chars().count() > MAX_ROOM_NAME_CODE_POINTS {
        return Err("invalid_room_name");
    }
    if name.chars().any(|c| (c as u32) < 0x20 || c == '\u{7f}') {
        return Err("invalid_room_name");
    }
    Ok(name.to_owned())
}

/// Validate/trim room topic.
pub fn validate_room_topic(raw: &str) -> Result<String, &'static str> {
    let topic = raw.trim();
    if topic.chars().count() > MAX_ROOM_TOPIC_CODE_POINTS {
        return Err("invalid_topic");
    }
    if topic.chars().any(|c| (c as u32) < 0x20 || c == '\u{7f}') {
        return Err("invalid_topic");
    }
    Ok(topic.to_owned())
}

/// Validate room kind the client may create.
pub fn validate_room_kind(kind: proto::RoomKind) -> Result<(), &'static str> {
    match kind {
        proto::RoomKind::Group
        | proto::RoomKind::Direct
        | proto::RoomKind::Forum
        | proto::RoomKind::Document => Ok(()),
        proto::RoomKind::Unspecified => Err("unsupported_value"),
    }
}

/// Normalize initial members: trim, drop empty/self, dedupe preserving order.
pub fn normalize_member_ids(raw: &[String], me_id: &str) -> Result<Vec<String>, &'static str> {
    let mut out: Vec<String> = Vec::new();
    for candidate in raw {
        let id = candidate.trim();
        if id.is_empty() {
            return Err("invalid_members");
        }
        if id == me_id {
            continue;
        }
        if !out.iter().any(|existing| existing == id) {
            out.push(id.to_owned());
        }
    }
    if out.len() > MAX_INITIAL_MEMBERS {
        return Err("invalid_members");
    }
    Ok(out)
}

/// Create-room validation shared by reducer (sync feedback) and RPC layer.
pub fn validate_create_room(
    kind: proto::RoomKind,
    name: &str,
    topic: &str,
    member_ids: &[String],
    me_id: &str,
) -> Result<(String, String, Vec<String>), &'static str> {
    validate_room_kind(kind)?;
    let name = validate_room_name(kind, name)?;
    let topic = validate_room_topic(topic)?;
    let others = normalize_member_ids(member_ids, me_id)?;
    if kind == proto::RoomKind::Direct && others.len() != 1 {
        return Err("invalid_members");
    }
    Ok((name, topic, others))
}

/// Emoji reaction rule: single emoji grapheme/ZWJ sequence, <=64 bytes.
/// Full grapheme segmentation belongs to the emoji picker; this enforces the
/// wire size/non-empty contract and rejects whitespace/control input.
pub fn validate_emoji(emoji: &str) -> Result<(), &'static str> {
    if emoji.is_empty() || emoji.len() > MAX_EMOJI_BYTES {
        return Err("invalid_emoji");
    }
    if emoji.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("invalid_emoji");
    }
    Ok(())
}

/// Canonical 36-char UUID v4/v7 check mirroring the server's message id rule.
pub fn is_valid_message_id(id: &str) -> bool {
    if id.len() != 36 {
        return false;
    }
    let lower = id.to_ascii_lowercase();
    let bytes = lower.as_bytes();
    if bytes[8] != b'-' || bytes[13] != b'-' || bytes[18] != b'-' || bytes[23] != b'-' {
        return false;
    }
    if !bytes
        .iter()
        .enumerate()
        .all(|(i, b)| matches!(i, 8 | 13 | 18 | 23) || b.is_ascii_hexdigit())
    {
        return false;
    }
    matches!(bytes[14], b'4' | b'7') && matches!(bytes[19], b'8' | b'9' | b'a' | b'b')
}

/// Optional client_request_id/idempotency key: 1..=64 `[A-Za-z0-9_-]`.
pub fn validate_client_request_id(raw: &str) -> Result<(), &'static str> {
    if raw.is_empty() {
        return Ok(());
    }
    if raw.len() > MAX_CLIENT_REQUEST_ID
        || !raw
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err("invalid_idempotency_key");
    }
    Ok(())
}

/// ListRooms cursor/page_size validation (0 -> default 50, max 200, cursor <=512).
pub fn normalize_rooms_page(page_size: u32, cursor: &str) -> Result<(u32, &str), &'static str> {
    let size = if page_size == 0 {
        DEFAULT_ROOMS_PAGE_SIZE
    } else {
        page_size
    };
    if size > MAX_ROOMS_PAGE_SIZE {
        return Err("invalid_limit");
    }
    if cursor.len() > MAX_CURSOR_BYTES {
        return Err("invalid_cursor");
    }
    Ok((size, cursor))
}

/// GetHistory limit normalization (0 -> default 50, max 200).
pub fn normalize_history_limit(limit: u32) -> Result<u32, &'static str> {
    let limit = if limit == 0 {
        DEFAULT_HISTORY_LIMIT
    } else {
        limit
    };
    if limit > MAX_HISTORY_LIMIT {
        return Err("invalid_limit");
    }
    Ok(limit)
}

/// Validate history range (`after_seq >= 0`, `before_seq >= 0`, both set
/// requires `after_seq < before_seq`).
pub fn validate_history_range(after_seq: i64, before_seq: i64) -> Result<(), &'static str> {
    if after_seq < 0 || before_seq < 0 {
        return Err("invalid_range");
    }
    if after_seq > 0 && before_seq > 0 && after_seq >= before_seq {
        return Err("invalid_range");
    }
    Ok(())
}

pub fn room_kind_label(kind: proto::RoomKind) -> &'static str {
    match kind {
        proto::RoomKind::Group => "group",
        proto::RoomKind::Direct => "direct",
        proto::RoomKind::Forum => "forum",
        proto::RoomKind::Document => "document",
        proto::RoomKind::Unspecified => "room",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn message_text_boundaries() {
        assert!(validate_message_text("hello").is_ok());
        assert_eq!(validate_message_text("a\0b"), Err("text_invalid"));
        assert!(validate_message_text("line1\nline2\t!").is_ok());
        let max = "a".repeat(MAX_MESSAGE_TEXT_BYTES);
        assert!(validate_message_text(&max).is_ok());
        let over = "a".repeat(MAX_MESSAGE_TEXT_BYTES + 1);
        assert_eq!(validate_message_text(&over), Err("text_too_long"));
        assert_eq!(
            validate_message_body(proto::MessageKind::Text, "   ", 0),
            Err("text_empty")
        );
        assert_eq!(
            validate_message_body(proto::MessageKind::Text, "hi", 1),
            Err("attachments_invalid")
        );
        assert_eq!(
            validate_message_body(proto::MessageKind::File, "", 0),
            Err("attachments_invalid")
        );
        assert!(validate_message_body(proto::MessageKind::File, "", 1).is_ok());
        assert!(validate_message_body(proto::MessageKind::File, "caption", 10).is_ok());
        assert_eq!(
            validate_message_body(proto::MessageKind::File, "", 11),
            Err("attachments_invalid")
        );
        assert_eq!(
            validate_message_body(proto::MessageKind::System, "", 0),
            Err("unsupported_value")
        );
    }

    #[test]
    fn upload_validation_matches_backend() {
        assert_eq!(validate_filename(""), Err("invalid_filename"));
        assert_eq!(validate_filename("../x"), Err("invalid_filename"));
        assert_eq!(validate_filename("a/b.png"), Err("invalid_filename"));
        assert_eq!(validate_filename("ok.png"), Ok(()));
        assert_eq!(validate_filename(&"a".repeat(256)), Err("invalid_filename"));

        assert_eq!(
            validate_upload("a.png", "image/png", 0),
            Err("attachment_empty")
        );
        assert_eq!(
            validate_upload("a.png", "image/png", MAX_UPLOAD_BYTES + 1),
            Err("attachment_too_large")
        );
        assert_eq!(
            validate_upload("a.svg", "image/svg+xml", 10),
            Err("invalid_content_type")
        );
        assert!(validate_upload("a.png", "image/png", MAX_UPLOAD_BYTES).is_ok());
        assert_eq!(normalize_content_type(Some("  IMAGE/PNG ")), "image/png");
        assert_eq!(normalize_content_type(None), "application/octet-stream");
        assert_eq!(
            normalize_content_type(Some("image/svg+xml")),
            "image/svg+xml"
        );
    }

    #[test]
    fn kind_inference() {
        assert_eq!(infer_message_kind(&[]), proto::MessageKind::Text);
        assert_eq!(
            infer_message_kind(&["image/png", "image/jpeg"]),
            proto::MessageKind::Image
        );
        assert_eq!(
            infer_message_kind(&["audio/ogg"]),
            proto::MessageKind::Audio
        );
        assert_eq!(
            infer_message_kind(&["image/png", "application/pdf"]),
            proto::MessageKind::File
        );
    }

    #[test]
    fn room_and_member_validation() {
        assert_eq!(
            validate_create_room(proto::RoomKind::Group, "  ", "", &[], "me"),
            Err("invalid_room_name")
        );
        assert_eq!(
            validate_create_room(
                proto::RoomKind::Direct,
                "",
                "",
                &["a".into(), "b".into()],
                "me"
            ),
            Err("invalid_members")
        );
        assert_eq!(
            validate_create_room(
                proto::RoomKind::Direct,
                "",
                "",
                &["me".into(), "a".into(), "me".into()],
                "me"
            ),
            Ok(("".into(), "".into(), vec!["a".into()]))
        );
        assert_eq!(
            validate_room_name(proto::RoomKind::Group, &"x".repeat(65)),
            Err("invalid_room_name")
        );
        assert!(validate_room_name(proto::RoomKind::Group, &"x".repeat(64)).is_ok());
        assert_eq!(validate_emoji(""), Err("invalid_emoji"));
        assert!(validate_emoji("👍").is_ok());
        assert_eq!(validate_emoji(&"x".repeat(65)), Err("invalid_emoji"));
    }

    #[test]
    fn id_and_pagination_validation() {
        let id = uuid::Uuid::new_v4().to_string();
        assert!(is_valid_message_id(&id));
        assert!(is_valid_message_id(&id.to_uppercase()));
        assert!(!is_valid_message_id("not-a-uuid"));
        assert!(!is_valid_message_id("00000000-0000-1000-8000-000000000000"));
        assert_eq!(normalize_rooms_page(0, ""), Ok((50, "")));
        assert_eq!(normalize_rooms_page(200, ""), Ok((200, "")));
        assert_eq!(normalize_rooms_page(201, ""), Err("invalid_limit"));
        assert_eq!(normalize_history_limit(0), Ok(50));
        assert_eq!(normalize_history_limit(201), Err("invalid_limit"));
        assert_eq!(validate_history_range(5, 4), Err("invalid_range"));
        assert!(validate_history_range(0, 0).is_ok());
        assert_eq!(
            validate_client_request_id("bad key!"),
            Err("invalid_idempotency_key")
        );
        assert!(validate_client_request_id("req_123-ABC").is_ok());
    }
}
