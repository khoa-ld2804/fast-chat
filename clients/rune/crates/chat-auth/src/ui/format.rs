pub(super) fn session_expiry_text(expires_at_ms: i64, now: i64) -> String {
    if expires_at_ms <= 0 {
        "Expires unknown".into()
    } else if expires_at_ms <= now {
        "Expired".into()
    } else {
        format!("expires {}", format_when(expires_at_ms, now))
    }
}

pub(super) fn format_age(at_ms: i64, now: i64) -> String {
    if at_ms <= 0 {
        return "recently".into();
    }
    let delta = now - at_ms;
    if delta < 60_000 {
        "just now".into()
    } else {
        format!("{} ago", format_duration(delta))
    }
}

pub(super) fn format_when(at_ms: i64, now: i64) -> String {
    let delta = at_ms - now;
    if delta <= 0 {
        "now".into()
    } else {
        format!("in {}", format_duration(delta))
    }
}

pub(super) fn format_duration(ms: i64) -> String {
    let secs = (ms.max(0) as u64) / 1000;
    if secs < 60 {
        format!("{secs} s")
    } else if secs < 3600 {
        format!("{} min", (secs + 59) / 60)
    } else if secs < 86_400 {
        format!("{} h", (secs + 3599) / 3600)
    } else {
        format!("{} d", (secs + 86_399) / 86_400)
    }
}

pub(super) fn format_countdown(remaining_ms: u64, cap_ms: u64) -> String {
    let secs = (remaining_ms.min(cap_ms) + 999) / 1000;
    if secs < 60 {
        format!("{secs} s")
    } else {
        format!("{} min", (secs + 59) / 60)
    }
}
