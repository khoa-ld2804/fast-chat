use chat_core::proto::{Notification, NotificationSummary, ProjectEvent};

use crate::date::now_ms;

pub fn notification_summary_reducer(
    summary: NotificationSummary,
    unread_count: Option<u32>,
    latest: Option<Notification>,
) -> NotificationSummary {
    NotificationSummary {
        unread_count: unread_count.unwrap_or(summary.unread_count),
        latest_notification: latest.or(summary.latest_notification),
    }
}

pub fn project_event_channel(project_id: &str) -> String {
    format!("project:{project_id}")
}

pub fn is_project_event_channel(channel: &str) -> bool {
    channel.starts_with("project:") && channel.len() > "project:".len()
}

pub fn event_sent_ms(event: &ProjectEvent) -> i64 {
    if event.sent_at_ms > 0 {
        event.sent_at_ms
    } else {
        now_ms()
    }
}
