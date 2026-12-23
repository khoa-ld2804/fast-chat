//! Relative timestamp labels for search results.

/// Web-parity relative timestamp label (e.g. `just now`, `12m ago`, `3d ago`,
/// or `YYYY-MM-DD` for older timestamps).
pub fn relative_time_label(created_at_ms: Option<i64>, now_ms: i64) -> String {
    let Some(time) = created_at_ms else {
        return String::new();
    };
    let diff = (now_ms - time).max(0);
    const MINUTE: i64 = 60_000;
    const HOUR: i64 = 60 * MINUTE;
    const DAY: i64 = 24 * HOUR;
    if diff < 45_000 {
        "just now".to_owned()
    } else if diff < HOUR {
        format!(
            "{}m ago",
            ((diff as f64) / (MINUTE as f64)).round().max(1.0) as i64
        )
    } else if diff < DAY {
        format!(
            "{}h ago",
            ((diff as f64) / (HOUR as f64)).round().max(1.0) as i64
        )
    } else if diff < 7 * DAY {
        format!(
            "{}d ago",
            ((diff as f64) / (DAY as f64)).round().max(1.0) as i64
        )
    } else {
        let days = time.div_euclid(DAY);
        let (year, month, day) = civil_from_days(days);
        format!("{year:04}-{month:02}-{day:02}")
    }
}

/// Howard Hinnant's civil-from-days algorithm (UTC).
fn civil_from_days(days_since_epoch: i64) -> (i64, u32, u32) {
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097; // [0, 146096]
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365; // [0, 399]
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // [0, 365]
    let mp = (5 * doy + 2) / 153; // [0, 11]
    let d = doy - (153 * mp + 2) / 5 + 1; // [1, 31]
    let m = if mp < 10 { mp + 3 } else { mp - 9 }; // [1, 12]
    (if m <= 2 { y + 1 } else { y }, m as u32, d as u32)
}
