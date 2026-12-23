//! Realtime channel naming + subscription limits (`proto/chat/v1/events.proto`).
//!
//! Room-scoped payloads travel on `room:<room_id>`, own-device payloads on
//! `user:<user_id>`, project payloads on `project:<project_id>`.

use crate::CoreError;

pub const ROOM_CHANNEL_PREFIX: &str = "room:";
pub const USER_CHANNEL_PREFIX: &str = "user:";
pub const PROJECT_CHANNEL_PREFIX: &str = "project:";
/// `SubscribeRequest` allows 1..200 distinct room ids per subscription.
pub const MAX_SUBSCRIBED_ROOMS: usize = 200;
/// Up to 50 project channels per session in addition to room channels.
pub const MAX_SUBSCRIBED_PROJECTS: usize = 50;
pub const MAX_CHANNEL_ID_LENGTH: usize = 128;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChannelScope {
    Room,
    User,
    Project,
}

pub fn is_valid_channel_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= MAX_CHANNEL_ID_LENGTH
        && id.trim() == id
        && !id.chars().any(char::is_whitespace)
}

pub fn room_channel(room_id: &str) -> Result<String, CoreError> {
    named_channel(ROOM_CHANNEL_PREFIX, room_id)
}

pub fn user_channel(user_id: &str) -> Result<String, CoreError> {
    named_channel(USER_CHANNEL_PREFIX, user_id)
}

pub fn project_channel(project_id: &str) -> Result<String, CoreError> {
    named_channel(PROJECT_CHANNEL_PREFIX, project_id)
}

fn named_channel(prefix: &str, id: &str) -> Result<String, CoreError> {
    if !is_valid_channel_id(id) {
        return Err(CoreError::Protocol(format!("invalid {prefix} channel id")));
    }
    Ok(format!("{prefix}{id}"))
}

/// Parse `room:<id>` / `user:<id>` / `project:<id>`.
pub fn parse_channel(channel: &str) -> Option<(ChannelScope, String)> {
    let (scope, id) = if let Some(id) = channel.strip_prefix(ROOM_CHANNEL_PREFIX) {
        (ChannelScope::Room, id)
    } else if let Some(id) = channel.strip_prefix(USER_CHANNEL_PREFIX) {
        (ChannelScope::User, id)
    } else if let Some(id) = channel.strip_prefix(PROJECT_CHANNEL_PREFIX) {
        (ChannelScope::Project, id)
    } else {
        return None;
    };
    is_valid_channel_id(id).then(|| (scope, id.to_owned()))
}

/// Normalize + dedupe ids preserving order, enforcing the proto limit.
pub fn normalize_ids(
    ids: impl IntoIterator<Item = impl AsRef<str>>,
    max: usize,
) -> Result<Vec<String>, CoreError> {
    let mut out: Vec<String> = Vec::new();
    for raw in ids {
        let id = raw.as_ref().trim();
        if id.is_empty() || out.iter().any(|existing| existing == id) {
            continue;
        }
        if !is_valid_channel_id(id) {
            return Err(CoreError::Protocol("invalid channel id".into()));
        }
        out.push(id.to_owned());
    }
    if out.len() > max {
        return Err(CoreError::Protocol(format!(
            "too many channel ids: {} > {max}",
            out.len()
        )));
    }
    Ok(out)
}

/// Channel list for one realtime session: optional user channel, room
/// channels and project channels (in deterministic order).
pub fn session_channels(
    user_id: Option<&str>,
    room_ids: impl IntoIterator<Item = impl AsRef<str>>,
    project_ids: impl IntoIterator<Item = impl AsRef<str>>,
) -> Result<Vec<String>, CoreError> {
    let mut channels = Vec::new();
    if let Some(user_id) = user_id.filter(|id| !id.is_empty()) {
        channels.push(user_channel(user_id)?);
    }
    for id in normalize_ids(room_ids, MAX_SUBSCRIBED_ROOMS)? {
        channels.push(format!("{ROOM_CHANNEL_PREFIX}{id}"));
    }
    for id in normalize_ids(project_ids, MAX_SUBSCRIBED_PROJECTS)? {
        channels.push(format!("{PROJECT_CHANNEL_PREFIX}{id}"));
    }
    Ok(channels)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn channel_names_round_trip() {
        assert_eq!(room_channel("r-1").unwrap(), "room:r-1");
        assert_eq!(user_channel("u1").unwrap(), "user:u1");
        assert_eq!(project_channel("p1").unwrap(), "project:p1");
        assert_eq!(
            parse_channel("room:r-1"),
            Some((ChannelScope::Room, "r-1".into()))
        );
        assert_eq!(
            parse_channel("user:u1"),
            Some((ChannelScope::User, "u1".into()))
        );
        assert_eq!(parse_channel("room:"), None);
        assert_eq!(parse_channel("room:bad id"), None);
        assert_eq!(parse_channel("other:r-1"), None);
        assert!(room_channel("").is_err());
        assert!(room_channel("has space").is_err());
        assert!(room_channel(&"x".repeat(MAX_CHANNEL_ID_LENGTH + 1)).is_err());
    }

    #[test]
    fn session_channels_dedupe_and_enforce_limits() {
        let channels = session_channels(Some("u1"), ["r1", "r2", "r1", " "], ["p1", "p1"]).unwrap();
        assert_eq!(
            channels,
            vec!["user:u1", "room:r1", "room:r2", "project:p1"]
        );

        let too_many_rooms: Vec<String> = (0..=MAX_SUBSCRIBED_ROOMS)
            .map(|i| format!("r{i}"))
            .collect();
        assert!(session_channels(None, too_many_rooms, [] as [&str; 0]).is_err());
        let too_many_projects: Vec<String> = (0..=MAX_SUBSCRIBED_PROJECTS)
            .map(|i| format!("p{i}"))
            .collect();
        assert!(session_channels(None, [] as [&str; 0], too_many_projects).is_err());
    }
}
