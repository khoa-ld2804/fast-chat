//! Pure calendar date and display helpers (no local-time dependency).

use std::time::{SystemTime, UNIX_EPOCH};

use prost_types::Timestamp;

/// Days since 1970-01-01 for a civil date (Howard Hinnant algorithm).
pub fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = (month as i64 + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day as i64 - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146097 + doe - 719468
}

pub fn civil_from_days(days: i64) -> (i64, u32, u32) {
    let z = days + 719468;
    let era = if z >= 0 { z } else { z - 146096 } / 146097;
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m as u32, d as u32)
}

pub fn parse_iso_date(value: &str) -> Option<(i64, u32, u32)> {
    let bytes = value.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let num = |range: std::ops::Range<usize>| -> Option<i64> {
        let s = &value[range];
        if !s.bytes().all(|b| b.is_ascii_digit()) {
            return None;
        }
        s.parse().ok()
    };
    Some((num(0..4)?, num(5..7)? as u32, num(8..10)? as u32))
}

pub fn add_days_iso(iso_date: &str, days: i64) -> String {
    let Some((y, m, d)) = parse_iso_date(iso_date) else {
        return iso_date.to_string();
    };
    let total = days_from_civil(y, m, d) + days;
    let (ny, nm, nd) = civil_from_days(total);
    format!("{ny:04}-{nm:02}-{nd:02}")
}

pub fn date_to_iso(seconds_since_epoch: i64) -> String {
    let days = seconds_since_epoch.div_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

pub fn timestamp_to_ms(ts: Option<&Timestamp>) -> i64 {
    ts.map(|t| t.seconds.saturating_mul(1000) + (t.nanos as i64 / 1_000_000))
        .unwrap_or(0)
}

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Civil date for an epoch timestamp with an explicit UTC offset in minutes.
pub fn date_to_iso_offset(seconds_since_epoch: i64, offset_minutes: i32) -> String {
    let shifted = seconds_since_epoch + i64::from(offset_minutes) * 60;
    let days = shifted.div_euclid(86_400);
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Today's calendar date at an injected timestamp and UTC offset.
pub fn today_iso_at(timestamp_ms: i64, offset_minutes: i32) -> String {
    date_to_iso_offset(timestamp_ms.div_euclid(1000), offset_minutes)
}

/// Configured UTC offset in minutes (`CHAT_UTC_OFFSET_MINUTES`, default 0).
pub fn configured_utc_offset_minutes() -> i32 {
    std::env::var("CHAT_UTC_OFFSET_MINUTES")
        .ok()
        .and_then(|raw| raw.parse::<i32>().ok())
        .filter(|offset| (-14 * 60..=14 * 60).contains(offset))
        .unwrap_or(0)
}

/// Today's calendar date using the configured UTC offset (never silently UTC
/// when `CHAT_UTC_OFFSET_MINUTES` is provided by the shell).
pub fn local_today_iso() -> String {
    today_iso_at(now_ms(), configured_utc_offset_minutes())
}

pub fn timestamp_to_iso_date(ts: Option<&Timestamp>) -> String {
    date_to_iso(timestamp_to_ms(ts) / 1000)
}

/// Relative "10m ago" style timestamp for activity rows.
pub fn format_relative_time(ts_ms: i64, now_ms_value: i64) -> String {
    let diff = (now_ms_value - ts_ms).max(0) / 1000;
    if diff < 60 {
        "just now".into()
    } else if diff < 3600 {
        format!("{}m ago", diff / 60)
    } else if diff < 86_400 {
        format!("{}h ago", diff / 3600)
    } else if diff < 86_400 * 7 {
        format!("{}d ago", diff / 86_400)
    } else {
        date_to_iso(ts_ms / 1000)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn civil_round_trip_and_add_days() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(civil_from_days(0), (1970, 1, 1));
        assert_eq!(add_days_iso("2024-02-28", 1), "2024-02-29");
        assert_eq!(add_days_iso("2024-02-29", 1), "2024-03-01");
        assert_eq!(add_days_iso("2023-12-31", 1), "2024-01-01");
        assert_eq!(add_days_iso("2026-12-21", -1), "2026-12-20");
    }

    #[test]
    fn timestamp_helpers() {
        let ts = Timestamp {
            seconds: 86_400,
            nanos: 0,
        };
        assert_eq!(date_to_iso(86_400), "1970-01-02");
        // 2026-12-21 20:00 UTC = 2026-12-22 05:00 JST (+540).
        let ts_ms = 1_797_883_200_000;
        assert_eq!(today_iso_at(ts_ms, 0), "2026-12-21");
        assert_eq!(today_iso_at(ts_ms, 9 * 60), "2026-12-22");
        assert_eq!(date_to_iso_offset(86_400 - 60, 1), "1970-01-02");
        assert_eq!(timestamp_to_iso_date(Some(&ts)), "1970-01-02");
        assert_eq!(format_relative_time(0, 5_000), "just now");
        assert_eq!(format_relative_time(0, 120_000), "2m ago");
        assert_eq!(format_relative_time(0, 7_200_000), "2h ago");
        assert_eq!(format_relative_time(0, 86_400_000 * 3), "3d ago");
    }
}
