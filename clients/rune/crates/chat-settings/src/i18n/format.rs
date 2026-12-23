//! Deterministic locale-aware number, list, relative-time and date formatting.

use super::dictionary::{PluralCategory, plural_category};
use super::locale::LanguageId;

// ---------------------------------------------------------------------------
// Formatting (deterministic, no locale crate dependency)
// ---------------------------------------------------------------------------

fn separators(locale: LanguageId) -> (char, char) {
    match locale {
        LanguageId::En | LanguageId::Ja | LanguageId::Zh => (',', '.'),
        LanguageId::Vi | LanguageId::Es => ('.', ','),
        LanguageId::Fr => ('\u{202f}', ','),
    }
}

fn group_integer(digits: &str, group: char) -> String {
    let mut out = String::with_capacity(digits.len() + digits.len() / 3);
    for (index, ch) in digits.chars().enumerate() {
        if index > 0 && (digits.len() - index) % 3 == 0 {
            out.push(group);
        }
        out.push(ch);
    }
    out
}

/// Format a number with locale grouping/decimal separators.
pub fn format_number(locale: LanguageId, value: f64, max_fraction_digits: usize) -> String {
    if !value.is_finite() {
        return value.to_string();
    }
    let negative = value < 0.0;
    let magnitude = value.abs();
    let factor = 10f64.powi(max_fraction_digits as i32);
    let rounded = (magnitude * factor).round() / factor;
    let (group, decimal) = separators(locale);
    let mut text = format!("{:.*}", max_fraction_digits, rounded);
    if max_fraction_digits > 0 {
        while text.ends_with('0') {
            text.pop();
        }
        if text.ends_with('.') {
            text.pop();
        }
    }
    let (int_part, frac_part) = match text.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (text.as_str(), None),
    };
    let mut out = String::new();
    if negative && rounded != 0.0 {
        out.push('-');
    }
    out.push_str(&group_integer(int_part, group));
    if let Some(frac) = frac_part {
        out.push(decimal);
        out.push_str(frac);
    }
    out
}

/// Percentage from a 0–1 ratio (or raw percent when `raw` is true).
pub fn format_percent(locale: LanguageId, value: f64, raw: bool) -> String {
    let input = if raw { value / 100.0 } else { value };
    let number = format_number(locale, input * 100.0, 0);
    match locale {
        LanguageId::Es | LanguageId::Fr => format!("{number}\u{00a0}%"),
        _ => format!("{number}%"),
    }
}

/// Compact count (`1.2K` in English, locale-specific suffixes elsewhere).
pub fn format_compact_number(locale: LanguageId, value: f64) -> String {
    if !value.is_finite() {
        return value.to_string();
    }
    let magnitude = value.abs();
    let units: &[(f64, &str)] = match locale {
        LanguageId::En => &[(1e12, "T"), (1e9, "B"), (1e6, "M"), (1e3, "K")],
        LanguageId::Vi => &[(1e12, "Tr"), (1e9, "T"), (1e6, "Tr"), (1e3, "N")],
        LanguageId::Es => &[(1e12, "B"), (1e9, "mil M"), (1e6, "M"), (1e3, "mil")],
        LanguageId::Fr => &[(1e12, "Md"), (1e9, "Md"), (1e6, "M"), (1e3, "k")],
        LanguageId::Ja | LanguageId::Zh => {
            return format_number(locale, value, 3);
        }
    };
    for (threshold, suffix) in units {
        if magnitude >= *threshold {
            let scaled = value / threshold;
            let separator = match locale {
                LanguageId::En => "",
                LanguageId::Es | LanguageId::Fr | LanguageId::Vi => "\u{00a0}",
                LanguageId::Ja | LanguageId::Zh => "",
            };
            return format!("{}{separator}{suffix}", format_number(locale, scaled, 1));
        }
    }
    format_number(locale, value, 3)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RelativeTimeUnit {
    Second,
    Minute,
    Hour,
    Day,
    Week,
    Month,
    Year,
}

impl RelativeTimeUnit {
    fn forms(self, locale: LanguageId) -> (&'static str, &'static str) {
        match locale {
            LanguageId::En => match self {
                RelativeTimeUnit::Second => ("second", "seconds"),
                RelativeTimeUnit::Minute => ("minute", "minutes"),
                RelativeTimeUnit::Hour => ("hour", "hours"),
                RelativeTimeUnit::Day => ("day", "days"),
                RelativeTimeUnit::Week => ("week", "weeks"),
                RelativeTimeUnit::Month => ("month", "months"),
                RelativeTimeUnit::Year => ("year", "years"),
            },
            LanguageId::Vi => match self {
                RelativeTimeUnit::Second => ("giây", "giây"),
                RelativeTimeUnit::Minute => ("phút", "phút"),
                RelativeTimeUnit::Hour => ("giờ", "giờ"),
                RelativeTimeUnit::Day => ("ngày", "ngày"),
                RelativeTimeUnit::Week => ("tuần", "tuần"),
                RelativeTimeUnit::Month => ("tháng", "tháng"),
                RelativeTimeUnit::Year => ("năm", "năm"),
            },
            LanguageId::Ja => match self {
                RelativeTimeUnit::Second => ("秒", "秒"),
                RelativeTimeUnit::Minute => ("分", "分"),
                RelativeTimeUnit::Hour => ("時間", "時間"),
                RelativeTimeUnit::Day => ("日", "日"),
                RelativeTimeUnit::Week => ("週間", "週間"),
                RelativeTimeUnit::Month => ("か月", "か月"),
                RelativeTimeUnit::Year => ("年", "年"),
            },
            LanguageId::Es => match self {
                RelativeTimeUnit::Second => ("segundo", "segundos"),
                RelativeTimeUnit::Minute => ("minuto", "minutos"),
                RelativeTimeUnit::Hour => ("hora", "horas"),
                RelativeTimeUnit::Day => ("día", "días"),
                RelativeTimeUnit::Week => ("semana", "semanas"),
                RelativeTimeUnit::Month => ("mes", "meses"),
                RelativeTimeUnit::Year => ("año", "años"),
            },
            LanguageId::Fr => match self {
                RelativeTimeUnit::Second => ("seconde", "secondes"),
                RelativeTimeUnit::Minute => ("minute", "minutes"),
                RelativeTimeUnit::Hour => ("heure", "heures"),
                RelativeTimeUnit::Day => ("jour", "jours"),
                RelativeTimeUnit::Week => ("semaine", "semaines"),
                RelativeTimeUnit::Month => ("mois", "mois"),
                RelativeTimeUnit::Year => ("an", "ans"),
            },
            LanguageId::Zh => match self {
                RelativeTimeUnit::Second => ("秒钟", "秒钟"),
                RelativeTimeUnit::Minute => ("分钟", "分钟"),
                RelativeTimeUnit::Hour => ("小时", "小时"),
                RelativeTimeUnit::Day => ("天", "天"),
                RelativeTimeUnit::Week => ("周", "周"),
                RelativeTimeUnit::Month => ("个月", "个月"),
                RelativeTimeUnit::Year => ("年", "年"),
            },
        }
    }
}

/// Relative time, `numeric: "always"` (negative = past, positive = future).
pub fn format_relative_time(locale: LanguageId, value: i64, unit: RelativeTimeUnit) -> String {
    let (one, other) = unit.forms(locale);
    let label = match plural_category(locale, value) {
        PluralCategory::One => one,
        PluralCategory::Other => other,
    };
    let n = value.abs();
    match locale {
        LanguageId::En => {
            if value < 0 {
                format!("{n} {label} ago")
            } else {
                format!("in {n} {label}")
            }
        }
        LanguageId::Vi => {
            if value < 0 {
                format!("{n} {label} trước")
            } else {
                format!("sau {n} {label} nữa")
            }
        }
        LanguageId::Ja => {
            if value < 0 {
                format!("{n} {label}前")
            } else {
                format!("{n} {label}後")
            }
        }
        LanguageId::Es => {
            if value < 0 {
                format!("hace {n} {label}")
            } else {
                format!("dentro de {n} {label}")
            }
        }
        LanguageId::Fr => {
            if value < 0 {
                format!("il y a {n} {label}")
            } else {
                format!("dans {n} {label}")
            }
        }
        LanguageId::Zh => {
            if value < 0 {
                format!("{n}{label}前")
            } else {
                format!("{n}{label}后")
            }
        }
    }
}

/// Conjunction list ("Design, Product, and Quality").
pub fn format_list(locale: LanguageId, items: &[String]) -> String {
    match items {
        [] => String::new(),
        [one] => one.clone(),
        _ => {
            let head = &items[..items.len() - 1];
            let last = &items[items.len() - 1];
            match locale {
                LanguageId::En => {
                    if head.len() == 1 {
                        format!("{} and {}", head[0], last)
                    } else {
                        format!("{}, and {}", head.join(", "), last)
                    }
                }
                LanguageId::Vi => format!("{} và {}", head.join(", "), last),
                LanguageId::Es => format!("{} y {}", head.join(", "), last),
                LanguageId::Fr => format!("{} et {}", head.join(", "), last),
                LanguageId::Ja => items.join("、"),
                LanguageId::Zh => format!("{}和{}", head.join("、"), last),
            }
        }
    }
}

/// Convert Unix seconds (+ optional UTC offset in minutes) to (year, month, day, hour, minute).
fn civil_from_unix(epoch_seconds: i64, offset_minutes: i32) -> (i64, u32, u32, u32, u32) {
    let local = epoch_seconds + offset_minutes as i64 * 60;
    let days = local.div_euclid(86_400);
    let secs = local.rem_euclid(86_400);
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let mut year = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let month = if mp < 10 { mp + 3 } else { mp - 9 } as u32;
    if month <= 2 {
        year += 1;
    }
    let hour = (secs / 3_600) as u32;
    let minute = ((secs % 3_600) / 60) as u32;
    (year, month, day, hour, minute)
}

const EN_MONTHS: [&str; 12] = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];
const ES_MONTHS: [&str; 12] = [
    "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic",
];
const FR_MONTHS: [&str; 12] = [
    "janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.",
    "déc.",
];

/// Medium date + short time, deterministic given the UTC offset (minutes).
pub fn format_date_time(locale: LanguageId, epoch_seconds: i64, utc_offset_minutes: i32) -> String {
    let (year, month, day, hour, minute) = civil_from_unix(epoch_seconds, utc_offset_minutes);
    let m = (month as usize).clamp(1, 12) - 1;
    match locale {
        LanguageId::En => {
            let (h12, ampm) = match hour % 12 {
                0 => (12, "AM"),
                12 => (12, "PM"),
                h => (h, if hour < 12 { "AM" } else { "PM" }),
            };
            format!("{} {day}, {year}, {h12}:{minute:02} {ampm}", EN_MONTHS[m])
        }
        LanguageId::Vi => format!("{hour:02}:{minute:02} {day} thg {month}, {year}"),
        LanguageId::Ja => format!("{year}/{month:02}/{day:02} {hour:02}:{minute:02}"),
        LanguageId::Es => format!("{day} {} {year}, {hour:02}:{minute:02}", ES_MONTHS[m]),
        LanguageId::Fr => format!("{day} {} {year}, {hour:02}:{minute:02}", FR_MONTHS[m]),
        LanguageId::Zh => format!("{year}年{month}月{day}日 {hour:02}:{minute:02}"),
    }
}
