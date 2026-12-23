use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, PoisonError};

use tokio::sync::{Notify, mpsc};

use crate::CoreError;
use crate::realtime::event::RealtimeEvent;

use super::grant::{RealtimeChannels, RealtimeStatus};

/// Updates emitted by the realtime worker.
#[derive(Debug)]
pub enum RealtimeUpdate {
    Status(RealtimeStatus),
    Connected {
        client_id: String,
        ping_interval_s: u32,
        expires: bool,
        ttl_s: u32,
    },
    /// Subscription acknowledged; run RPC catch-up for this channel now.
    Subscribed {
        channel: String,
        recovered: bool,
        epoch: String,
        offset: u64,
    },
    /// Decoded `chat.v1` event from a publication payload.
    Publication {
        channel: String,
        event: RealtimeEvent,
    },
    /// A room join/leave happened; refresh presence via `GetPresence`.
    PresenceInvalidated {
        channel: String,
    },
    Disconnected {
        code: Option<u16>,
        reason: String,
        will_reconnect: bool,
    },
    Error(CoreError),
}

/// Coalescing control state shared by [`RealtimeHandle`] and the worker.
/// Replaces the old unbounded command queue: channel intent is a single
/// latest-value slot, token refresh is a monotonic signal, and close is a
/// sticky flag. No caller action can allocate without bound.
struct ControlState {
    channels: RealtimeChannels,
    refresh_seq: u64,
    closed: bool,
}

pub(super) struct ControlHub {
    state: std::sync::Mutex<ControlState>,
    notify: Notify,
}

impl ControlHub {
    pub(super) fn new(channels: RealtimeChannels) -> Arc<Self> {
        Arc::new(Self {
            state: std::sync::Mutex::new(ControlState {
                channels,
                refresh_seq: 0,
                closed: false,
            }),
            notify: Notify::new(),
        })
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, ControlState> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub(super) fn is_closed(&self) -> bool {
        self.lock().closed
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub(super) enum ControlEffect {
    None,
    Channels(RealtimeChannels),
    Refresh,
    Stop,
}

/// Worker-side cursor over shared coalescing control state.
pub(super) struct ControlCursor {
    hub: Arc<ControlHub>,
    seen_channels: RealtimeChannels,
    seen_refresh: u64,
}

impl ControlCursor {
    pub(super) fn new(hub: Arc<ControlHub>, channels: RealtimeChannels) -> Self {
        Self {
            hub,
            seen_channels: channels,
            seen_refresh: 0,
        }
    }

    pub(super) fn current_effect(&self) -> ControlEffect {
        let state = self.hub.lock();
        if state.closed {
            return ControlEffect::Stop;
        }
        if state.channels != self.seen_channels {
            return ControlEffect::Channels(state.channels.clone());
        }
        if state.refresh_seq != self.seen_refresh {
            return ControlEffect::Refresh;
        }
        ControlEffect::None
    }

    /// Wait until control state differs from what the worker has consumed.
    pub(super) async fn wait_change(&self) -> ControlEffect {
        loop {
            let effect = self.current_effect();
            if !matches!(effect, ControlEffect::None) {
                return effect;
            }
            let notified = self.hub.notify.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            if matches!(self.current_effect(), ControlEffect::None) {
                notified.await;
            }
        }
    }

    /// Consume the latest control effect, updating the seen cursor. A channel
    /// update also absorbs pending refresh signals because the reconnect
    /// fetches a fresh grant anyway.
    pub(super) fn take(&mut self) -> ControlEffect {
        let state = self.hub.lock();
        if state.closed {
            return ControlEffect::Stop;
        }
        if state.channels != self.seen_channels {
            self.seen_channels = state.channels.clone();
            self.seen_refresh = state.refresh_seq;
            return ControlEffect::Channels(state.channels.clone());
        }
        if state.refresh_seq != self.seen_refresh {
            self.seen_refresh = state.refresh_seq;
            return ControlEffect::Refresh;
        }
        ControlEffect::None
    }

    pub(super) async fn next(&mut self) -> ControlEffect {
        loop {
            let _ = self.wait_change().await;
            let effect = self.take();
            if !matches!(effect, ControlEffect::None) {
                return effect;
            }
        }
    }
}

/// Cheap-to-clone control handle for the background realtime worker.
#[derive(Clone)]
pub struct RealtimeHandle {
    pub(super) control: Arc<ControlHub>,
    pub(super) join: Arc<std::sync::Mutex<Option<tokio::task::JoinHandle<()>>>>,
}

impl std::fmt::Debug for RealtimeHandle {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RealtimeHandle")
            .field("closed", &self.control.is_closed())
            .finish()
    }
}

impl RealtimeHandle {
    /// Replace subscription intent; the worker reconnects with fresh tokens.
    /// Multiple updates coalesce to the latest intent.
    pub fn update_channels(&self, channels: RealtimeChannels) {
        let changed = {
            let mut state = self.control.lock();
            if state.closed || state.channels == channels {
                false
            } else {
                state.channels = channels;
                true
            }
        };
        if changed {
            self.control.notify.notify_waiters();
        }
    }

    /// Force a token refresh (reconnect + refetch grant).
    pub fn refresh_tokens(&self) {
        let changed = {
            let mut state = self.control.lock();
            if state.closed {
                false
            } else {
                state.refresh_seq = state.refresh_seq.wrapping_add(1);
                true
            }
        };
        if changed {
            self.control.notify.notify_waiters();
        }
    }

    /// Stop the worker and close the WebSocket.
    pub fn close(&self) {
        let mut state = self.control.lock();
        if !state.closed {
            state.closed = true;
            drop(state);
            self.control.notify.notify_waiters();
        }
    }

    /// Await worker shutdown (call after [`Self::close`]).
    pub async fn join(&self) {
        let handle = self.join.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(handle) = handle {
            let _ = handle.await;
        }
    }

    /// Abort the worker task immediately.
    pub fn abort(&self) {
        if let Some(handle) = self.join.lock().unwrap_or_else(|e| e.into_inner()).take() {
            handle.abort();
        }
    }
}

/// Bounded receiver for [`RealtimeUpdate`] delivered by [`spawn_realtime`].
///
/// Capacity comes from [`RealtimeConfig::update_channel_capacity`]. Safe
/// verbose updates (`Status`, `PresenceInvalidated`) are coalesced/dropped
/// when full; state-bearing updates (`Publication`, `Subscribed`,
/// `Connected`, `Disconnected`, `Error`) apply backpressure instead of being
/// dropped silently. Consumers must keep draining promptly.
pub struct RealtimeUpdateReceiver {
    pub(super) rx: mpsc::Receiver<RealtimeUpdate>,
    pub(super) space: Arc<Notify>,
}

impl RealtimeUpdateReceiver {
    /// Await the next update, freeing a queue slot for the worker.
    pub async fn recv(&mut self) -> Option<RealtimeUpdate> {
        let update = self.rx.recv().await;
        if update.is_some() {
            self.space.notify_waiters();
        }
        update
    }

    /// Non-blocking receive, freeing a queue slot for the worker on success.
    pub fn try_recv(&mut self) -> Result<RealtimeUpdate, mpsc::error::TryRecvError> {
        let result = self.rx.try_recv();
        if result.is_ok() {
            self.space.notify_waiters();
        }
        result
    }

    /// Drain up to `max` ready updates (useful for UI frame pumps).
    pub fn drain_up_to(&mut self, max: usize, out: &mut Vec<RealtimeUpdate>) {
        for _ in 0..max {
            match self.try_recv() {
                Ok(update) => out.push(update),
                Err(_) => break,
            }
        }
    }

    /// Close the receiver; the worker stops waiting to enqueue updates.
    pub fn close(&mut self) {
        self.rx.close();
        self.space.notify_waiters();
    }
}

impl Drop for RealtimeUpdateReceiver {
    fn drop(&mut self) {
        self.space.notify_waiters();
    }
}

impl std::fmt::Debug for RealtimeUpdateReceiver {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("RealtimeUpdateReceiver")
            .field("capacity", &self.rx.capacity())
            .finish()
    }
}

/// Worker-side bounded update sender with drop/coalesce policy.
pub(super) struct UpdateSink {
    tx: mpsc::Sender<RealtimeUpdate>,
    space: Arc<Notify>,
    pub(super) coalesced: AtomicU64,
}

impl UpdateSink {
    pub(super) fn new(tx: mpsc::Sender<RealtimeUpdate>, space: Arc<Notify>) -> Self {
        Self {
            tx,
            space,
            coalesced: AtomicU64::new(0),
        }
    }

    fn is_coalescible(update: &RealtimeUpdate) -> bool {
        matches!(
            update,
            RealtimeUpdate::Status(_) | RealtimeUpdate::PresenceInvalidated { .. }
        )
    }

    pub(super) async fn send(&self, update: RealtimeUpdate) {
        if Self::is_coalescible(&update) {
            match self.tx.try_send(update) {
                Ok(()) => {}
                Err(mpsc::error::TrySendError::Full(_)) => {
                    self.coalesced.fetch_add(1, Ordering::Relaxed);
                }
                Err(mpsc::error::TrySendError::Closed(_)) => {}
            }
            return;
        }
        let mut pending = Some(update);
        loop {
            let notified = self.space.notified();
            tokio::pin!(notified);
            notified.as_mut().enable();
            let next = pending.take().expect("update retained until enqueued");
            match self.tx.try_send(next) {
                Ok(()) => return,
                Err(mpsc::error::TrySendError::Closed(_)) => return,
                Err(mpsc::error::TrySendError::Full(returned)) => {
                    pending = Some(returned);
                    notified.await;
                }
            }
        }
    }
}
