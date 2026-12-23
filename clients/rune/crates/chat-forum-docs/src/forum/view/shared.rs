//! Shared stack-key helpers and author display labels.

use crate::i18n::t as i18n_t;

pub(super) fn stack_key(prefix: &str, id: &str, emit: &mut dyn FnMut(&str)) {
    const CAP: usize = 192;
    let n = prefix.len() + id.len();
    if n <= CAP {
        let mut buf = [0u8; CAP];
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        buf[prefix.len()..n].copy_from_slice(id.as_bytes());
        if let Ok(key) = std::str::from_utf8(&buf[..n]) {
            emit(key);
            return;
        }
    }
    emit(&format!("{prefix}{id}"));
}

pub(super) fn stack_index_key(prefix: &str, index: usize, emit: &mut dyn FnMut(&str)) {
    let mut digits = [0u8; 20];
    let mut n = 0;
    let mut value = index;
    loop {
        digits[n] = b'0' + (value % 10) as u8;
        n += 1;
        value /= 10;
        if value == 0 {
            break;
        }
    }
    let total = prefix.len() + n;
    let mut buf = [0u8; 64];
    if total <= buf.len() {
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        for i in 0..n {
            buf[prefix.len() + i] = digits[n - 1 - i];
        }
        if let Ok(key) = std::str::from_utf8(&buf[..total]) {
            emit(key);
        }
    }
}

pub(super) fn author_initials(author_id: &str) -> String {
    let trimmed = author_id.trim();
    if trimmed.is_empty() {
        return "?".to_owned();
    }
    trimmed
        .chars()
        .filter(|c| c.is_alphanumeric())
        .take(2)
        .collect::<String>()
        .to_uppercase()
}

pub fn author_label(author_id: &str) -> String {
    let trimmed = author_id.trim();
    if trimmed.is_empty() {
        return i18n_t("forum.unknown");
    }
    if trimmed.len() <= 14 {
        return trimmed.to_owned();
    }
    let tail: String = trimmed
        .chars()
        .rev()
        .take(6)
        .collect::<Vec<_>>()
        .into_iter()
        .rev()
        .collect();
    format!("…{tail}")
}
