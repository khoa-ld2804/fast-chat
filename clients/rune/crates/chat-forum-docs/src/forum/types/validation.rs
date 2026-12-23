//! Forum input validation and page-size clamping.

use crate::error::{DomainError, DomainResult};
use crate::validation::{code_point_len, has_invalid_control, is_uuid_v7};

use super::enums::*;
use super::models::*;

// ---------- Validation (docs/10 §3.5) ----------

pub fn validate_client_id(value: &str, field: &str) -> DomainResult<()> {
    if is_uuid_v7(value) {
        Ok(())
    } else {
        Err(DomainError::invalid("invalid_id").with_field(field))
    }
}

/// Post title: trimmed, 1–160 code points, no newlines or controls.
pub fn validate_post_title(raw: &str) -> DomainResult<String> {
    if has_invalid_control(raw, false) {
        return Err(DomainError::invalid("invalid_post_title").with_field("title"));
    }
    let trimmed = raw.trim();
    let length = code_point_len(trimmed);
    if length < 1 {
        return Err(DomainError::invalid("invalid_post_title").with_field("title"));
    }
    if length > FORUM_POST_TITLE_LIMIT {
        return Err(DomainError::invalid("post_title_too_long")
            .with_field("title")
            .with_limit(FORUM_POST_TITLE_LIMIT as u64));
    }
    Ok(trimmed.to_owned())
}

/// Post body: 0–10,000 UTF-8 bytes; controls except `\n`/`\t` rejected; never mutated.
pub fn validate_post_body(raw: &str) -> DomainResult<()> {
    if has_invalid_control(raw, true) {
        return Err(DomainError::invalid("post_body_invalid").with_field("body_markdown"));
    }
    if raw.len() > FORUM_POST_BODY_BYTES_LIMIT {
        return Err(DomainError::invalid("post_body_too_long")
            .with_field("body_markdown")
            .with_limit(FORUM_POST_BODY_BYTES_LIMIT as u64));
    }
    Ok(())
}

/// Comment body: 1–4,000 UTF-8 bytes, not whitespace-only, controls rejected.
pub fn validate_comment_body(raw: &str) -> DomainResult<()> {
    if has_invalid_control(raw, true) {
        return Err(DomainError::invalid("comment_body_invalid").with_field("body_markdown"));
    }
    if raw.len() > FORUM_COMMENT_BODY_BYTES_LIMIT {
        return Err(DomainError::invalid("comment_body_too_long")
            .with_field("body_markdown")
            .with_limit(FORUM_COMMENT_BODY_BYTES_LIMIT as u64));
    }
    if raw.trim().is_empty() {
        return Err(DomainError::invalid("comment_body_empty").with_field("body_markdown"));
    }
    Ok(())
}

/// Tags: 0–5 entries, each trimmed 1–24 code points with no whitespace/control, unique.
pub fn validate_tags(raw: &[String]) -> DomainResult<Vec<String>> {
    if raw.len() > FORUM_TAGS_LIMIT {
        return Err(DomainError::invalid("too_many_tags")
            .with_field("tags")
            .with_limit(FORUM_TAGS_LIMIT as u64));
    }
    let mut tags: Vec<String> = Vec::with_capacity(raw.len());
    for item in raw {
        if has_invalid_control(item, true) {
            return Err(DomainError::invalid("invalid_tag").with_field("tags"));
        }
        let trimmed = item.trim();
        if trimmed.is_empty()
            || code_point_len(trimmed) > FORUM_TAG_CODE_POINTS_LIMIT
            || trimmed.chars().any(char::is_whitespace)
            || tags.iter().any(|existing| existing == trimmed)
        {
            return Err(DomainError::invalid("invalid_tag").with_field("tags"));
        }
        tags.push(trimmed.to_owned());
    }
    Ok(tags)
}

/// Reply depth guard: roots are depth 1, max server depth is 8.
pub fn validate_depth(depth: u32) -> DomainResult<()> {
    if depth > FORUM_MAX_DEPTH {
        return Err(DomainError::failed_precondition("max_depth_exceeded")
            .with_field("parent_comment_id")
            .with_limit(FORUM_MAX_DEPTH as u64));
    }
    Ok(())
}

/// Page size default/max normalization for ListForumPosts.
pub fn clamp_post_limit(limit: u32) -> u32 {
    if limit == 0 {
        FORUM_PAGE_LIMIT
    } else {
        limit.min(FORUM_PAGE_LIMIT)
    }
}

/// Page size default/max normalization for ListForumComments.
pub fn clamp_comment_limit(limit: u32) -> u32 {
    if limit == 0 {
        FORUM_COMMENT_PAGE_LIMIT
    } else {
        limit.min(FORUM_COMMENT_PAGE_LIMIT)
    }
}

pub fn make_post_draft(
    client_post_id: &str,
    title: &str,
    body_markdown: &str,
    tags: &[String],
) -> ForumPostDraft {
    ForumPostDraft {
        client_post_id: client_post_id.to_owned(),
        title: title.to_owned(),
        body_markdown: body_markdown.to_owned(),
        tags: tags.to_vec(),
    }
}
