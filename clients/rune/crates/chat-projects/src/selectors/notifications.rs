use super::*;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NotificationItem {
    pub day: String,
    pub label: String,
    pub items: Vec<Notification>,
}

/// Group notifications by UTC date with Today/Yesterday labels.
pub fn group_notifications_by_day(
    notifications: &[Notification],
    today: &str,
) -> Vec<NotificationItem> {
    let yesterday = add_days_iso(today, -1);
    let mut order: Vec<String> = Vec::new();
    let mut groups: HashMap<String, Vec<Notification>> = HashMap::new();
    for n in notifications {
        let day = crate::date::timestamp_to_iso_date(n.created_at.as_ref());
        if !groups.contains_key(&day) {
            order.push(day.clone());
        }
        groups.entry(day).or_default().push(n.clone());
    }
    order.sort_by(|a, b| b.cmp(a));
    order
        .into_iter()
        .map(|day| {
            let label = if day == today {
                "Today".into()
            } else if day == yesterday {
                "Yesterday".into()
            } else {
                day.clone()
            };
            NotificationItem {
                day: day.clone(),
                label,
                items: groups.remove(&day).unwrap_or_default(),
            }
        })
        .collect()
}

pub fn unread_count(notifications: &[Notification]) -> usize {
    notifications.iter().filter(|n| n.read_at.is_none()).count()
}
