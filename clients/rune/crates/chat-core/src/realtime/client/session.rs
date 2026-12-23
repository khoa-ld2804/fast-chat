use std::collections::{HashMap, HashSet};
use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use tokio::time::Instant;
use tokio_tungstenite::tungstenite::Message as WsMessage;

use crate::CoreError;
use crate::config::RealtimeConfig;
use crate::realtime::event::decode_publication;
use crate::realtime::protocol::{
    Command, ConnectResult, FrameDecoder, MAX_FRAME_BYTES, Publication, Push, Reply,
    SubscribeRequest,
};

use super::MIN_TOKEN_REFRESH_DELAY;
use super::control::{ControlCursor, ControlEffect, RealtimeUpdate, UpdateSink};
use super::grant::{RealtimeChannels, RealtimeGrant};
use super::protocol::{is_terminal_disconnect_code, now_ms};
use super::transport::{Ws, is_empty_reply, send_command, send_pong};

pub(super) enum SessionEnd {
    ReconnectNow,
    TokenRefresh,
    ReconnectBackoff,
    ChannelsChanged,
    Stop,
}

#[allow(clippy::too_many_arguments)]
pub(super) async fn run_session(
    mut ws: Ws,
    config: &RealtimeConfig,
    active_channels: &[String],
    grant: &RealtimeGrant,
    connect_result: &ConnectResult,
    control: &mut ControlCursor,
    channels: &mut RealtimeChannels,
    updates: &UpdateSink,
) -> SessionEnd {
    let mut decoder = FrameDecoder::new(MAX_FRAME_BYTES.min(config.max_frame_bytes));
    let mut next_id: u32 = 2;
    let mut pending_subs: HashMap<u32, String> = HashMap::new();
    let mut subscribed: HashSet<String> = HashSet::new();

    for channel in active_channels {
        let id = next_id;
        next_id = next_id.wrapping_add(1).max(2);
        let command = Command {
            id,
            subscribe: Some(SubscribeRequest {
                channel: channel.clone(),
                token: grant.token_for(channel),
                join_leave: channel.starts_with("room:"),
                ..Default::default()
            }),
            ..Default::default()
        };
        if let Err(err) = send_command(&mut ws, &command).await {
            updates.send(RealtimeUpdate::Error(err)).await;
            return SessionEnd::ReconnectBackoff;
        }
        pending_subs.insert(id, channel.clone());
    }

    // Server pings disabled (`ping == 0`) means no idle timeout; do not churn
    // healthy connections every minute.
    let idle_limit = (connect_result.ping > 0).then(|| {
        Duration::from_secs(
            (connect_result.ping as u64)
                .saturating_mul(2)
                .saturating_add(5),
        )
    });
    let mut last_inbound = Instant::now();

    // Refresh by reconnecting shortly before the shared token expiry. The
    // server has no durable replay buffer; callers re-run RPC catch-up on the
    // fresh `Subscribed` signal.
    let refresh_at = if grant.expires_at_ms > 0 {
        let now = now_ms();
        let margin = config.token_refresh_margin.as_millis() as i64;
        let remaining = grant
            .expires_at_ms
            .saturating_sub(margin)
            .saturating_sub(now);
        let delay = Duration::from_millis(remaining.max(0) as u64);
        Some(Instant::now() + delay.max(MIN_TOKEN_REFRESH_DELAY))
    } else {
        None
    };

    loop {
        let idle_deadline = idle_limit.map(|limit| last_inbound + limit);
        tokio::select! {
            biased;
            _ = control.wait_change() => {
                match control.take() {
                    ControlEffect::Channels(next) => {
                        *channels = next;
                        close_ws(&mut ws).await;
                        return SessionEnd::ChannelsChanged;
                    }
                    ControlEffect::Refresh => {
                        close_ws(&mut ws).await;
                        return SessionEnd::ReconnectNow;
                    }
                    ControlEffect::Stop => {
                        close_ws(&mut ws).await;
                        return SessionEnd::Stop;
                    }
                    ControlEffect::None => {}
                }
            }
            frame = ws.next() => {
                let Some(frame) = frame else {
                    updates
                        .send(RealtimeUpdate::Disconnected {
                            code: None,
                            reason: "connection closed".into(),
                            will_reconnect: true,
                        })
                        .await;
                    return SessionEnd::ReconnectBackoff;
                };
                let frame = match frame {
                    Ok(frame) => frame,
                    Err(err) => {
                        updates
                            .send(RealtimeUpdate::Error(CoreError::Transport(
                                format!("realtime read: {err}"),
                            )))
                            .await;
                        return SessionEnd::ReconnectBackoff;
                    }
                };
                last_inbound = Instant::now();
                match frame {
                    WsMessage::Binary(data) => {
                        let replies = match decoder.feed_replies(&data) {
                            Ok(replies) => replies,
                            Err(err) => {
                                updates.send(RealtimeUpdate::Error(err)).await;
                                return SessionEnd::ReconnectBackoff;
                            }
                        };
                        for reply in replies {
                            if let Some(end) = handle_reply(
                                &mut ws,
                                reply,
                                connect_result,
                                &mut pending_subs,
                                &mut subscribed,
                                updates,
                            ).await {
                                close_ws(&mut ws).await;
                                return end;
                            }
                        }
                    }
                    WsMessage::Ping(payload) => {
                        if let Err(err) = ws.send(WsMessage::Pong(payload)).await {
                            updates
                                .send(RealtimeUpdate::Error(CoreError::Transport(
                                    format!("realtime pong: {err}"),
                                )))
                                .await;
                            return SessionEnd::ReconnectBackoff;
                        }
                    }
                    WsMessage::Pong(_) => {}
                    WsMessage::Text(_) => {
                        updates
                            .send(RealtimeUpdate::Error(CoreError::Protocol(
                                "realtime server sent a text frame; expected binary Protobuf"
                                    .into(),
                            )))
                            .await;
                        return SessionEnd::ReconnectBackoff;
                    }
                    WsMessage::Close(frame) => {
                        let (code, reason) = match frame {
                            Some(frame) => (Some(frame.code.into()), frame.reason.to_string()),
                            None => (None, "closed".into()),
                        };
                        updates
                            .send(RealtimeUpdate::Disconnected {
                                code,
                                reason: reason.clone(),
                                will_reconnect: true,
                            })
                            .await;
                        return SessionEnd::ReconnectBackoff;
                    }
                    WsMessage::Frame(_) => {}
                }
            }
            _ = sleep_until_opt(idle_deadline) => {
                updates
                    .send(RealtimeUpdate::Disconnected {
                        code: None,
                        reason: "server ping timeout".into(),
                        will_reconnect: true,
                    })
                    .await;
                return SessionEnd::ReconnectBackoff;
            }
            _ = sleep_until_opt(refresh_at) => {
                close_ws(&mut ws).await;
                return SessionEnd::TokenRefresh;
            }
        }
    }
}

async fn sleep_until_opt(deadline: Option<Instant>) {
    match deadline {
        Some(deadline) => tokio::time::sleep_until(deadline).await,
        None => std::future::pending::<()>().await,
    }
}

/// Graceful WebSocket close bounded so a stalled peer cannot block shutdown.
async fn close_ws(ws: &mut Ws) {
    let _ = tokio::time::timeout(Duration::from_secs(1), ws.close(None)).await;
}

/// Handle one decoded server Reply; returns `Some(SessionEnd)` when the
/// session should end.
async fn handle_reply(
    ws: &mut Ws,
    reply: Reply,
    connect_result: &ConnectResult,
    pending_subs: &mut HashMap<u32, String>,
    subscribed: &mut HashSet<String>,
    updates: &UpdateSink,
) -> Option<SessionEnd> {
    if is_empty_reply(&reply) {
        // Server ping: respond with pong only when negotiated.
        if connect_result.pong {
            if let Err(err) = send_pong(ws).await {
                updates.send(RealtimeUpdate::Error(err)).await;
                return Some(SessionEnd::ReconnectBackoff);
            }
        }
        return None;
    }

    if let Some(push) = reply.push {
        return handle_push(ws, push, updates).await;
    }

    if reply.id != 0 {
        if let Some(channel) = pending_subs.remove(&reply.id) {
            if let Some(error) = reply.error {
                updates
                    .send(RealtimeUpdate::Error(CoreError::Realtime {
                        code: error.code,
                        message: format!("subscribe {channel}: {}", error.message),
                        temporary: error.temporary,
                    }))
                    .await;
                // Do not stay connected permanently missing the channel:
                // reconnect so the subscription is retried with fresh tokens.
                return Some(SessionEnd::ReconnectBackoff);
            }
            if let Some(result) = reply.subscribe {
                subscribed.insert(channel.clone());
                // Signal catch-up before replaying publications so callers do
                // not process live events before their RPC catch-up runs.
                updates
                    .send(RealtimeUpdate::Subscribed {
                        channel: channel.clone(),
                        recovered: result.recovered,
                        epoch: result.epoch,
                        offset: result.offset,
                    })
                    .await;
                for publication in result.publications {
                    emit_publication(&channel, publication, updates).await;
                }
                return None;
            }
            updates
                .send(RealtimeUpdate::Error(CoreError::Protocol(format!(
                    "subscribe reply for {channel} missing SubscribeResult"
                ))))
                .await;
            return None;
        }
        if let Some(error) = reply.error {
            updates
                .send(RealtimeUpdate::Error(CoreError::Realtime {
                    code: error.code,
                    message: error.message,
                    temporary: error.temporary,
                }))
                .await;
        }
    }
    None
}

async fn handle_push(ws: &mut Ws, push: Push, updates: &UpdateSink) -> Option<SessionEnd> {
    let channel = push.channel.clone();
    if let Some(publication) = push.pub_ {
        if !channel.is_empty() {
            emit_publication(&channel, publication, updates).await;
        }
    } else if push.join.is_some() || push.leave.is_some() {
        if !channel.is_empty() {
            updates
                .send(RealtimeUpdate::PresenceInvalidated { channel })
                .await;
        }
    } else if let Some(unsubscribe) = push.unsubscribe {
        updates
            .send(RealtimeUpdate::Disconnected {
                code: Some(unsubscribe.code as u16),
                reason: format!("unsubscribed from {channel}: {}", unsubscribe.reason),
                will_reconnect: unsubscribe.code >= 2500,
            })
            .await;
        if unsubscribe.code >= 2500 {
            return Some(SessionEnd::ReconnectBackoff);
        }
    } else if let Some(disconnect) = push.disconnect {
        let terminal = is_terminal_disconnect_code(disconnect.code);
        updates
            .send(RealtimeUpdate::Disconnected {
                code: Some(disconnect.code as u16),
                reason: disconnect.reason,
                will_reconnect: !terminal,
            })
            .await;
        if terminal {
            return Some(SessionEnd::Stop);
        }
        return Some(SessionEnd::ReconnectBackoff);
    }
    let _ = ws;
    None
}

async fn emit_publication(channel: &str, publication: Publication, updates: &UpdateSink) {
    if publication.delta {
        // Delta compression is never negotiated by this client.
        updates
            .send(RealtimeUpdate::Error(CoreError::Protocol(
                "received delta publication without negotiation".into(),
            )))
            .await;
        return;
    }
    if publication.removed || !publication.key.is_empty() {
        // Map publications are not used by Fast Chat channels.
        return;
    }
    match decode_publication(channel, &publication.data) {
        Ok(Some(event)) => {
            updates
                .send(RealtimeUpdate::Publication {
                    channel: channel.to_owned(),
                    event,
                })
                .await;
        }
        Ok(None) => {}
        Err(err) => {
            // Skip malformed/unknown payloads without breaking delivery.
            updates.send(RealtimeUpdate::Error(err)).await;
        }
    }
}
