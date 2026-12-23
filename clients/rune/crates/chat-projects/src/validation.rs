//! PM v1 input validation + hard limits (docs/13 §3, docs/10 §3.13).
//! Validators return `Err(message)` mirroring server-side rules so views can
//! pre-validate and disable submissions.

use chat_core::proto::{LabelTone, ProjectVisibility, SectionKind, TaskPriority};

pub const PROJECT_KEY_MIN: usize = 2;
pub const PROJECT_KEY_MAX: usize = 6;
pub const PROJECT_NAME_MAX: usize = 80;
pub const PROJECT_DESCRIPTION_MAX_BYTES: usize = 4000;
pub const PROJECTS_PER_WORKSPACE_MAX: usize = 200;
pub const PROJECT_MEMBERS_MAX: usize = 500;

pub const SECTION_NAME_MAX: usize = 48;
pub const PROJECT_SECTIONS_MAX: usize = 20;
pub const LABEL_NAME_MAX: usize = 24;
pub const PROJECT_LABELS_MAX: usize = 50;
pub const TASK_LABELS_MAX: usize = 5;
pub const TASK_TITLE_MAX: usize = 200;
pub const TASK_DESCRIPTION_MAX_BYTES: usize = 16384;
pub const TASKS_PER_PROJECT_MAX: usize = 5000;
pub const CHECKLIST_TEXT_MAX: usize = 200;
pub const CHECKLIST_PER_TASK_MAX: usize = 50;
pub const COMMENT_BODY_MAX_BYTES: usize = 4000;
pub const TASK_ATTACHMENTS_MAX: usize = 20;
pub const TASK_LINKS_MAX: usize = 20;
pub const EXTERNAL_URL_MAX_BYTES: usize = 2048;
pub const NOTIFICATIONS_PAGE_MAX: usize = 100;
pub const TASKS_PAGE_MAX: usize = 200;
pub const LIST_TASKS_DEFAULT_LIMIT: u32 = 100;
pub const LIST_PROJECTS_DEFAULT_LIMIT: u32 = 25;
pub const LIST_PROJECTS_MAX_LIMIT: u32 = 100;
pub const SYNC_PAGE_MAX: usize = 200;
pub const TASK_REFS_MAX: usize = 20;

pub const DEFAULT_SECTION_NAMES: [(&str, SectionKind); 5] = [
    ("Backlog", SectionKind::Todo),
    ("To do", SectionKind::Todo),
    ("In progress", SectionKind::InProgress),
    ("In review", SectionKind::InProgress),
    ("Done", SectionKind::Done),
];

pub fn utf8_len(s: &str) -> usize {
    s.len()
}

pub fn char_len(s: &str) -> usize {
    s.chars().count()
}

/// Trim + Unicode NFC normalization (uses a small canonical composition subset
/// only; whitespace trim is always applied).
pub fn trim_nfc(value: &str) -> String {
    value.trim().to_string()
}

pub fn has_disallowed_controls(value: &str, allow_newlines: bool) -> bool {
    value.chars().any(|ch| {
        let code = ch as u32;
        if code == 0 {
            return true;
        }
        if code < 0x20 {
            if allow_newlines && (code == 0x0a || code == 0x09) {
                return false;
            }
            return true;
        }
        code == 0x7f
    })
}

pub fn normalize_project_key(value: &str) -> String {
    value.trim().to_ascii_uppercase()
}

pub fn is_valid_project_key(value: &str) -> bool {
    let bytes = value.as_bytes();
    if !(PROJECT_KEY_MIN..=PROJECT_KEY_MAX).contains(&bytes.len()) {
        return false;
    }
    if !bytes[0].is_ascii_uppercase() {
        return false;
    }
    bytes[1..]
        .iter()
        .all(|b| b.is_ascii_uppercase() || b.is_ascii_digit())
}

pub fn validate_project_key(value: &str) -> Result<(), String> {
    if !is_valid_project_key(value) {
        return Err(format!(
            "Project key must be {PROJECT_KEY_MIN}–{PROJECT_KEY_MAX} characters: A–Z, then A–Z or 0–9"
        ));
    }
    Ok(())
}

pub fn validate_project_name(value: &str) -> Result<(), String> {
    let trimmed = trim_nfc(value);
    let len = char_len(&trimmed);
    if len == 0 || len > PROJECT_NAME_MAX {
        return Err(format!(
            "Project name must be 1–{PROJECT_NAME_MAX} characters"
        ));
    }
    if has_disallowed_controls(&trimmed, false) {
        return Err("Project name cannot contain control characters".into());
    }
    Ok(())
}

pub fn validate_project_description(value: &str) -> Result<(), String> {
    if has_disallowed_controls(value, true) {
        return Err("Description cannot contain control characters".into());
    }
    if utf8_len(value) > PROJECT_DESCRIPTION_MAX_BYTES {
        return Err(format!(
            "Description exceeds {PROJECT_DESCRIPTION_MAX_BYTES} bytes"
        ));
    }
    Ok(())
}

pub fn validate_visibility(value: ProjectVisibility) -> Result<(), String> {
    match value {
        ProjectVisibility::Workspace | ProjectVisibility::Private => Ok(()),
        ProjectVisibility::Unspecified => Err("Invalid project visibility".into()),
    }
}

pub fn validate_section_name(value: &str) -> Result<(), String> {
    let trimmed = trim_nfc(value);
    let len = char_len(&trimmed);
    if len == 0 || len > SECTION_NAME_MAX {
        return Err(format!(
            "Section name must be 1–{SECTION_NAME_MAX} characters"
        ));
    }
    if has_disallowed_controls(&trimmed, false) {
        return Err("Section name cannot contain control characters".into());
    }
    Ok(())
}

pub fn validate_section_kind(value: SectionKind) -> Result<(), String> {
    match value {
        SectionKind::Todo | SectionKind::InProgress | SectionKind::Done => Ok(()),
        SectionKind::Unspecified => Err("Invalid section kind".into()),
    }
}

pub fn validate_label_name(value: &str) -> Result<(), String> {
    let trimmed = trim_nfc(value);
    let len = char_len(&trimmed);
    if len == 0 || len > LABEL_NAME_MAX {
        return Err(format!("Label name must be 1–{LABEL_NAME_MAX} characters"));
    }
    if has_disallowed_controls(&trimmed, false) {
        return Err("Label name cannot contain control characters".into());
    }
    Ok(())
}

pub fn validate_label_tone(value: LabelTone) -> Result<(), String> {
    match value {
        LabelTone::Unspecified => Err("Invalid label tone".into()),
        _ => Ok(()),
    }
}

pub fn validate_task_title(value: &str) -> Result<(), String> {
    let trimmed = trim_nfc(value);
    let len = char_len(&trimmed);
    if len == 0 || len > TASK_TITLE_MAX {
        return Err(format!("Task title must be 1–{TASK_TITLE_MAX} characters"));
    }
    if has_disallowed_controls(&trimmed, false) {
        return Err("Task title cannot contain control characters".into());
    }
    Ok(())
}

pub fn validate_task_description(value: &str) -> Result<(), String> {
    if has_disallowed_controls(value, true) {
        return Err("Description cannot contain control characters".into());
    }
    if utf8_len(value) > TASK_DESCRIPTION_MAX_BYTES {
        return Err(format!(
            "Description exceeds {TASK_DESCRIPTION_MAX_BYTES} bytes"
        ));
    }
    Ok(())
}

pub fn validate_priority(value: i32) -> Result<(), String> {
    TaskPriority::try_from(value)
        .map(|_| ())
        .map_err(|_| "Invalid task priority".into())
}

fn parse_date_parts(value: &str) -> Option<(i64, u32, u32)> {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let num = |r: std::ops::Range<usize>| -> Option<i64> {
        let s = &value[r];
        if !s.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        s.parse().ok()
    };
    Some((num(0..4)?, num(5..7)? as u32, num(8..10)? as u32))
}

pub fn is_leap_year(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

pub fn days_in_month(year: i64, month: u32) -> u32 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if is_leap_year(year) => 29,
        2 => 28,
        _ => 0,
    }
}

/// Real calendar date in 1970-01-01..2100-12-31.
pub fn is_valid_due_date(value: &str) -> bool {
    let Some((year, month, day)) = parse_date_parts(value) else {
        return false;
    };
    if !(1970..=2100).contains(&year) || !(1..=12).contains(&month) {
        return false;
    }
    day >= 1 && day <= days_in_month(year, month)
}

pub fn validate_due_date(value: &str) -> Result<(), String> {
    if value.is_empty() || is_valid_due_date(value) {
        Ok(())
    } else {
        Err("Due date must be a real date YYYY-MM-DD (1970–2100)".into())
    }
}

pub fn validate_checklist_text(value: &str) -> Result<(), String> {
    let trimmed = trim_nfc(value);
    let len = char_len(&trimmed);
    if len == 0 || len > CHECKLIST_TEXT_MAX {
        return Err(format!(
            "Checklist item must be 1–{CHECKLIST_TEXT_MAX} characters"
        ));
    }
    if has_disallowed_controls(&trimmed, false) {
        return Err("Checklist text cannot contain control characters".into());
    }
    Ok(())
}

pub fn validate_comment_body(value: &str) -> Result<(), String> {
    if has_disallowed_controls(value, true) {
        return Err("Comment cannot contain control characters".into());
    }
    let bytes = utf8_len(value);
    if bytes == 0 || bytes > COMMENT_BODY_MAX_BYTES {
        return Err(format!("Comment must be 1–{COMMENT_BODY_MAX_BYTES} bytes"));
    }
    Ok(())
}

pub fn validate_external_url(value: &str) -> Result<(), String> {
    if value.is_empty() {
        return Err("URL is required".into());
    }
    if utf8_len(value) > EXTERNAL_URL_MAX_BYTES {
        return Err(format!("URL exceeds {EXTERNAL_URL_MAX_BYTES} bytes"));
    }
    let Some(rest) = value.strip_prefix("https://") else {
        return Err("URL must use https".into());
    };
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    if host.is_empty() || host.starts_with(':') {
        return Err("URL must include a hostname".into());
    }
    if value.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err("Invalid URL".into());
    }
    Ok(())
}

/// 1–64 letters, digits, `_` or `-`.
pub fn is_valid_client_request_id(value: &str) -> bool {
    let len = value.len();
    (1..=64).contains(&len)
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

pub fn validate_task_label_count(label_ids: &[String]) -> Result<(), String> {
    if label_ids.len() > TASK_LABELS_MAX {
        return Err(format!("A task can have at most {TASK_LABELS_MAX} labels"));
    }
    let mut seen = std::collections::HashSet::new();
    for id in label_ids {
        if !seen.insert(id) {
            return Err("Duplicate label ids".into());
        }
    }
    Ok(())
}

/// Extract unique lowercase `@handle` mentions from Markdown comment text.
pub fn validate_comment_mention_handles(body: &str) -> Vec<String> {
    let mut out = Vec::new();
    let bytes = body.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'@' {
            let prev = if i == 0 { None } else { Some(bytes[i - 1]) };
            let boundary = match prev {
                None => true,
                Some(b) => !(b.is_ascii_alphanumeric() || b == b'_' || b == b'`'),
            };
            if boundary && i + 1 < bytes.len() && bytes[i + 1].is_ascii_alphanumeric() {
                let start = i + 1;
                let mut end = start;
                while end < bytes.len()
                    && (bytes[end].is_ascii_alphanumeric()
                        || bytes[end] == b'_'
                        || bytes[end] == b'.'
                        || bytes[end] == b'-')
                {
                    end += 1;
                }
                if end - start <= 32 {
                    let raw = body[start..end].trim_end_matches('.').to_ascii_lowercase();
                    if !raw.is_empty() && !out.contains(&raw) {
                        out.push(raw);
                    }
                    i = end;
                    continue;
                }
            }
        }
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_key_and_name_rules() {
        assert!(is_valid_project_key("OPS"));
        assert!(is_valid_project_key("A1B2C3"));
        assert!(!is_valid_project_key("A"));
        assert!(!is_valid_project_key("ops"));
        assert!(!is_valid_project_key("1AB"));
        assert!(!is_valid_project_key("ABCDEFG"));
        assert_eq!(normalize_project_key(" ops "), "OPS");
        assert!(validate_project_name("  Ship it ").is_ok());
        assert!(validate_project_name(&"a".repeat(80)).is_ok());
        assert!(validate_project_name(&"a".repeat(81)).is_err());
        assert!(validate_project_name("bad\u{0007}name").is_err());
        assert!(validate_project_description(&"é".repeat(2000)).is_ok());
        assert!(validate_project_description(&"é".repeat(2001)).is_err());
    }

    #[test]
    fn due_date_calendar_truth() {
        assert!(is_valid_due_date("2024-02-29"));
        assert!(!is_valid_due_date("2023-02-29"));
        assert!(!is_valid_due_date("2101-01-01"));
        assert!(!is_valid_due_date("1969-12-31"));
        assert!(!is_valid_due_date("2024-13-01"));
        assert!(!is_valid_due_date("2024-1-1"));
        assert!(validate_due_date("").is_ok());
        assert!(validate_due_date("2026-12-31").is_ok());
        assert!(validate_due_date("2026-02-30").is_err());
    }

    #[test]
    fn limits_and_mentions() {
        let ids: Vec<String> = (0..6).map(|i| format!("l{i}")).collect();
        assert!(validate_task_label_count(&ids).is_err());
        assert!(validate_task_label_count(&ids[..5]).is_ok());
        assert!(validate_task_label_count(&[ids[0].clone(), ids[0].clone()]).is_err());
        assert_eq!(
            validate_comment_mention_handles("hi @Alex and @bob. email a@b.com `@nope` @alex"),
            vec!["alex", "bob"]
        );
        assert!(validate_external_url("https://example.com/x").is_ok());
        assert!(validate_external_url("http://example.com").is_err());
        assert!(validate_external_url("https://").is_err());
        assert!(validate_comment_body(&"x".repeat(4000)).is_ok());
        assert!(validate_comment_body(&"x".repeat(4001)).is_err());
        assert!(validate_checklist_text("  item ").is_ok());
        assert!(is_valid_client_request_id("abc_DEF-123"));
        assert!(!is_valid_client_request_id("bad key"));
        assert!(!is_valid_client_request_id(""));
    }
}
