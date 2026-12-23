use std::collections::HashMap;

use crate::realtime::channels::{
    MAX_SUBSCRIBED_PROJECTS, MAX_SUBSCRIBED_ROOMS, normalize_ids, session_channels,
};
use crate::{ChatRpc, CoreError};

/// Validate the server-provided or configured WebSocket URL before sending any
/// credentials: `wss://` for non-loopback, loopback-only `ws://` dev, and the
/// host must match the configured realtime host.
pub(super) fn resolve_ws_url(grant_url: &str, fallback: &str) -> Result<String, CoreError> {
    let fallback_url = crate::config::validate_ws_url("realtime.ws_url", fallback.trim())?;
    let trimmed = grant_url.trim();
    if trimmed.is_empty() {
        return Ok(fallback.trim().to_owned());
    }
    let grant = crate::config::validate_ws_url("grant.ws_url", trimmed)?;
    let fallback_host = fallback_url.host_str().unwrap_or_default();
    let grant_host = grant.host_str().unwrap_or_default();
    if !fallback_host.eq_ignore_ascii_case(grant_host) {
        return Err(CoreError::Config(format!(
            "grant.ws_url host {grant_host:?} does not match configured realtime host {fallback_host:?}"
        )));
    }
    Ok(trimmed.to_owned())
}

/// Realtime connection status surfaced to UI.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RealtimeStatus {
    Disconnected,
    Connecting,
    Connected,
    Reconnecting,
    Closed,
}

/// Token bundle returned by `RealtimeService.GetRealtimeToken`.
/// `Debug` redacts connection and channel JWTs.
#[derive(Clone, Default, PartialEq, Eq)]
pub struct RealtimeGrant {
    /// Centrifugo WebSocket URL (`ws://host:58000/connection/websocket`).
    pub ws_url: String,
    /// Connection JWT.
    pub token: String,
    /// Per-channel subscription JWTs keyed by `room:<id>` / `user:<id>` /
    /// `project:<id>`.
    pub channel_tokens: HashMap<String, String>,
    /// Shared expiry (Unix ms); 0 when unknown.
    pub expires_at_ms: i64,
}

impl RealtimeGrant {
    pub fn from_proto(
        response: crate::proto::GetRealtimeTokenResponse,
        fallback_ws_url: &str,
    ) -> Self {
        let channel_tokens = response
            .channel_tokens
            .into_iter()
            .filter(|t| !t.channel.is_empty())
            .map(|t| (t.channel, t.token))
            .collect();
        Self {
            ws_url: if response.ws_url.is_empty() {
                fallback_ws_url.to_owned()
            } else {
                response.ws_url
            },
            token: response.token,
            channel_tokens,
            expires_at_ms: response.expires_at_ms,
        }
    }

    pub fn token_for(&self, channel: &str) -> String {
        self.channel_tokens
            .get(channel)
            .cloned()
            .unwrap_or_default()
    }
}

impl std::fmt::Debug for RealtimeGrant {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RealtimeGrant")
            .field("ws_url", &self.ws_url)
            .field("has_token", &!self.token.is_empty())
            .field("token_len", &self.token.len())
            .field("channel_token_count", &self.channel_tokens.len())
            .field("expires_at_ms", &self.expires_at_ms)
            .finish()
    }
}

/// Desired channel subscriptions. Empty `user_id` = no user channel.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct RealtimeChannels {
    pub user_id: Option<String>,
    pub room_ids: Vec<String>,
    pub project_ids: Vec<String>,
}

impl RealtimeChannels {
    pub fn new(
        user_id: Option<impl Into<String>>,
        room_ids: impl IntoIterator<Item = impl Into<String>>,
        project_ids: impl IntoIterator<Item = impl Into<String>>,
    ) -> Self {
        Self {
            user_id: user_id.map(Into::into).filter(|s: &String| !s.is_empty()),
            room_ids: room_ids.into_iter().map(Into::into).collect(),
            project_ids: project_ids.into_iter().map(Into::into).collect(),
        }
    }

    pub(super) fn resolved(&self) -> Result<Vec<String>, CoreError> {
        session_channels(self.user_id.as_deref(), &self.room_ids, &self.project_ids)
    }

    pub(super) fn grant_args(&self) -> Result<(Vec<String>, Vec<String>), CoreError> {
        Ok((
            normalize_ids(&self.room_ids, MAX_SUBSCRIBED_ROOMS)?,
            normalize_ids(&self.project_ids, MAX_SUBSCRIBED_PROJECTS)?,
        ))
    }
}

/// Fetch a fresh realtime grant using the authenticated RPC client.
/// Empty server `ws_url` is left empty so the worker falls back to the
/// configured `RealtimeConfig.ws_url`; use
/// [`fetch_realtime_grant_with_fallback`] when an explicit fallback is needed.
pub async fn fetch_realtime_grant(
    rpc: &ChatRpc,
    room_ids: &[String],
    project_ids: &[String],
) -> Result<RealtimeGrant, CoreError> {
    fetch_realtime_grant_with_fallback(rpc, room_ids, project_ids, "").await
}

/// Fetch a fresh realtime grant, using `fallback_ws_url` when the server
/// omits `ws_url`.
pub async fn fetch_realtime_grant_with_fallback(
    rpc: &ChatRpc,
    room_ids: &[String],
    project_ids: &[String],
    fallback_ws_url: &str,
) -> Result<RealtimeGrant, CoreError> {
    let request = crate::proto::GetRealtimeTokenRequest {
        room_ids: room_ids.to_vec(),
        project_ids: project_ids.to_vec(),
    };
    let mut req = tonic::Request::new(request);
    req.set_timeout(crate::rpc::timeouts::READ);
    let response = rpc
        .realtime()
        .get_realtime_token(req)
        .await
        .map_err(CoreError::from_status)?
        .into_inner();
    Ok(RealtimeGrant::from_proto(response, fallback_ws_url))
}
