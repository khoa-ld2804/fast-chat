use std::sync::Arc;
use std::time::Duration;

use tokio::sync::{Notify, mpsc};

use crate::CoreError;
use crate::config::RealtimeConfig;

use super::control::{
    ControlCursor, ControlEffect, ControlHub, RealtimeHandle, RealtimeUpdate,
    RealtimeUpdateReceiver, UpdateSink,
};
use super::grant::{RealtimeChannels, RealtimeGrant, RealtimeStatus, resolve_ws_url};
use super::protocol::{is_terminal_disconnect_code, now_ms};
use super::session::{SessionEnd, run_session};
use super::transport::{connect_ws, handshake};

/// Stop the worker for terminal realtime codes (3500-3999, 4500-4999),
/// including during grant fetch/handshake.
pub(super) async fn stop_on_terminal_error(err: &CoreError, updates: &UpdateSink) -> bool {
    let CoreError::Realtime {
        code,
        message,
        temporary,
    } = err
    else {
        return false;
    };
    if *temporary || !is_terminal_disconnect_code(*code) {
        return false;
    }
    updates.send(RealtimeUpdate::Error(err.clone())).await;
    updates
        .send(RealtimeUpdate::Disconnected {
            code: u16::try_from(*code).ok(),
            reason: message.clone(),
            will_reconnect: false,
        })
        .await;
    true
}
/// Spawn the realtime worker.
///
/// `fetch_grant(room_ids, project_ids)` is called on start, on token refresh,
/// and after reconnects/channel changes. The returned bounded receiver yields
/// status and decoded events; dropping it stops delivery (the worker still
/// stops when the handle is closed/dropped). Control commands coalesce through
/// a shared latest-value hub; updates are bounded by
/// [`RealtimeConfig::update_channel_capacity`].
pub fn spawn_realtime<F, Fut>(
    config: RealtimeConfig,
    channels: RealtimeChannels,
    fetch_grant: F,
) -> (RealtimeHandle, RealtimeUpdateReceiver)
where
    F: Fn(Vec<String>, Vec<String>) -> Fut + Send + Sync + 'static,
    Fut: std::future::Future<Output = Result<RealtimeGrant, CoreError>> + Send + 'static,
{
    let control = ControlHub::new(channels.clone());
    let cursor = ControlCursor::new(control.clone(), channels.clone());
    let capacity = config.update_channel_capacity.max(1);
    let (upd_tx, upd_rx) = mpsc::channel(capacity);
    let space = Arc::new(Notify::new());
    let updates = UpdateSink::new(upd_tx, space.clone());
    let fetch_inner = Arc::new(fetch_grant);
    let fetch: FetchFn = Arc::new(move |rooms, projects| {
        let fetch_inner = fetch_inner.clone();
        Box::pin(async move { fetch_inner(rooms, projects).await })
    });
    let join = tokio::spawn(worker(config, channels, fetch, updates, cursor));
    (
        RealtimeHandle {
            control,
            join: Arc::new(std::sync::Mutex::new(Some(join))),
        },
        RealtimeUpdateReceiver { rx: upd_rx, space },
    )
}

type FetchFn = Arc<
    dyn Fn(
            Vec<String>,
            Vec<String>,
        ) -> std::pin::Pin<
            Box<dyn std::future::Future<Output = Result<RealtimeGrant, CoreError>> + Send>,
        > + Send
        + Sync,
>;

async fn worker(
    config: RealtimeConfig,
    mut channels: RealtimeChannels,
    fetch: FetchFn,
    updates: UpdateSink,
    mut control: ControlCursor,
) {
    let mut status = RealtimeStatus::Disconnected;
    let mut ever_connected = false;
    let mut attempt: u32 = 0;

    'worker: loop {
        let resolved = match channels.resolved() {
            Ok(channels) => channels,
            Err(err) => {
                updates.send(RealtimeUpdate::Error(err)).await;
                match wait_for_command(&mut control, &mut channels).await {
                    CmdEffect::Channels => continue 'worker,
                    CmdEffect::Refresh => {
                        attempt = 0;
                        continue 'worker;
                    }
                    CmdEffect::Stop => break 'worker,
                }
            }
        };

        if resolved.is_empty() {
            set_status(&updates, &mut status, RealtimeStatus::Disconnected).await;
            match wait_for_command(&mut control, &mut channels).await {
                CmdEffect::Channels | CmdEffect::Refresh => continue 'worker,
                CmdEffect::Stop => break 'worker,
            }
        }

        set_status(
            &updates,
            &mut status,
            if ever_connected {
                RealtimeStatus::Reconnecting
            } else {
                RealtimeStatus::Connecting
            },
        )
        .await;

        let (room_ids, project_ids) = match channels.grant_args() {
            Ok(args) => args,
            Err(err) => {
                updates.send(RealtimeUpdate::Error(err)).await;
                if let CmdEffect::Stop =
                    wait_for_retry(&mut control, &mut channels, config.reconnect_initial).await
                {
                    break 'worker;
                }
                continue 'worker;
            }
        };

        let fetch = fetch.clone();
        let grant = match tokio::time::timeout(
            config.connect_timeout,
            fetch(room_ids.clone(), project_ids.clone()),
        )
        .await
        {
            Ok(Ok(grant)) => grant,
            Ok(Err(err)) => {
                if stop_on_terminal_error(&err, &updates).await {
                    break 'worker;
                }
                updates.send(RealtimeUpdate::Error(err)).await;
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
            Err(_) => {
                updates
                    .send(RealtimeUpdate::Error(CoreError::Transport(
                        "realtime grant request timed out".into(),
                    )))
                    .await;
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
        };

        // `channels` may have changed while the grant was in flight; the
        // session uses the channel list matching this grant.
        let active_channels = resolved;
        let ws_url = match resolve_ws_url(&grant.ws_url, &config.ws_url) {
            Ok(url) => url,
            Err(err) => {
                updates.send(RealtimeUpdate::Error(err)).await;
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
        };

        let connected = tokio::time::timeout(config.connect_timeout, connect_ws(&ws_url)).await;
        let ws = match connected {
            Ok(Ok(ws)) => ws,
            Ok(Err(err)) => {
                if stop_on_terminal_error(&err, &updates).await {
                    break 'worker;
                }
                updates.send(RealtimeUpdate::Error(err)).await;
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
            Err(_) => {
                updates
                    .send(RealtimeUpdate::Error(CoreError::Transport(
                        "realtime websocket connect timed out".into(),
                    )))
                    .await;
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
        };

        let handshake =
            tokio::time::timeout(config.connect_timeout, handshake(ws, &config, &grant)).await;
        let (ws, connect_result) = match handshake {
            Ok(Ok(pair)) => pair,
            Ok(Err(err)) => {
                if stop_on_terminal_error(&err, &updates).await {
                    break 'worker;
                }
                updates.send(RealtimeUpdate::Error(err)).await;
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
            Err(_) => {
                updates
                    .send(RealtimeUpdate::Error(CoreError::Transport(
                        "realtime connect handshake timed out".into(),
                    )))
                    .await;
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
        };

        ever_connected = true;
        let margin_ms = config.token_refresh_margin.as_millis() as i64;
        let grant_stale =
            grant.expires_at_ms > 0 && grant.expires_at_ms.saturating_sub(margin_ms) <= now_ms();
        if !grant_stale {
            attempt = 0;
        }
        set_status(&updates, &mut status, RealtimeStatus::Connected).await;
        updates
            .send(RealtimeUpdate::Connected {
                client_id: connect_result.client.clone(),
                ping_interval_s: connect_result.ping,
                expires: connect_result.expires,
                ttl_s: connect_result.ttl,
            })
            .await;

        match run_session(
            ws,
            &config,
            &active_channels,
            &grant,
            &connect_result,
            &mut control,
            &mut channels,
            &updates,
        )
        .await
        {
            SessionEnd::ChannelsChanged => continue 'worker,
            SessionEnd::ReconnectNow => {
                attempt = 0;
                continue 'worker;
            }
            SessionEnd::TokenRefresh => {
                // Back off at least once before reconnecting for a refresh so
                // stale/immediately-expiring grants cannot spin.
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
            SessionEnd::ReconnectBackoff => {
                set_status(&updates, &mut status, RealtimeStatus::Reconnecting).await;
                if let BackoffEffect::Stop =
                    backoff(&config, attempt, &mut control, &mut channels).await
                {
                    break 'worker;
                }
                attempt = attempt.saturating_add(1);
                continue 'worker;
            }
            SessionEnd::Stop => break 'worker,
        }
    }

    set_status(&updates, &mut status, RealtimeStatus::Closed).await;
}

async fn set_status(updates: &UpdateSink, current: &mut RealtimeStatus, next: RealtimeStatus) {
    if *current != next {
        *current = next;
        updates.send(RealtimeUpdate::Status(next)).await;
    }
}

enum CmdEffect {
    Channels,
    Refresh,
    Stop,
}

async fn wait_for_command(
    control: &mut ControlCursor,
    channels: &mut RealtimeChannels,
) -> CmdEffect {
    match control.next().await {
        ControlEffect::Channels(next) => {
            *channels = next;
            CmdEffect::Channels
        }
        ControlEffect::Refresh => CmdEffect::Refresh,
        ControlEffect::Stop | ControlEffect::None => CmdEffect::Stop,
    }
}

async fn wait_for_retry(
    control: &mut ControlCursor,
    channels: &mut RealtimeChannels,
    delay: Duration,
) -> CmdEffect {
    tokio::select! {
        effect = wait_for_command(control, channels) => effect,
        _ = tokio::time::sleep(delay) => CmdEffect::Refresh,
    }
}

enum BackoffEffect {
    Retry,
    Stop,
}

/// Wait before reconnecting; control changes can cut the wait short.
async fn backoff(
    config: &RealtimeConfig,
    attempt: u32,
    control: &mut ControlCursor,
    channels: &mut RealtimeChannels,
) -> BackoffEffect {
    let shift = attempt.min(6);
    let base = config
        .reconnect_initial
        .saturating_mul(1u32 << shift)
        .min(config.reconnect_max);
    // Small jitter derived from the attempt keeps reconnect storms apart.
    let jitter =
        Duration::from_millis(((attempt as u64 * 37) % 101) * base.as_millis() as u64 / 500);
    let delay = base + jitter;
    match wait_for_retry(control, channels, delay).await {
        CmdEffect::Stop => BackoffEffect::Stop,
        CmdEffect::Channels | CmdEffect::Refresh => BackoffEffect::Retry,
    }
}
