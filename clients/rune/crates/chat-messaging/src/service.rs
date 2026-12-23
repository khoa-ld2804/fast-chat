//! Async effect executor: runs [`Effect`]s against the real Go core (RPC),
//! RustFS (presigned HTTP PUT), and the shared Centrifugo realtime worker.

use std::collections::{BTreeMap, HashMap};
use std::time::Duration;

use chat_core::AppConfig;
use chat_core::proto;
use chat_core::realtime::{
    RealtimeChannels, RealtimeHandle, RealtimeStatus, RealtimeUpdateReceiver, fetch_realtime_grant,
    spawn_realtime,
};
use chat_core::rpc::ChatRpc;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;

use crate::backend::{MessagingBackend, upload_expires_at_ms};
use crate::state::{Action, Effect, MessagingError, MessagingState};
use crate::upload::{UploadControl, UploadError, put_upload};

/// State the UI must capture before handing one effect to
/// [`MessagingService::execute_remote_effect`].
#[derive(Debug, Clone, Default)]
pub struct EffectContext {
    /// Room row for `LoadRoom` (initial history).
    pub room: Option<proto::Room>,
    /// Current user id for `CreateRoom`.
    pub me_id: String,
    /// Local last sequence for `CatchUp`.
    pub last_seq: i64,
}

/// Reducer actions (in order) produced by one remote effect.
#[derive(Debug, Default)]
pub struct RemoteEffectOutcome {
    pub actions: Vec<Action>,
    pub error: Option<MessagingError>,
}

/// Executes messaging effects and owns background upload/realtime tasks.
pub struct MessagingService {
    backend: MessagingBackend,
    controls: HashMap<String, UploadControl>,
    upload_tasks: HashMap<String, JoinHandle<()>>,
    upload_tx: mpsc::UnboundedSender<Action>,
    upload_rx: mpsc::UnboundedReceiver<Action>,
    desired_channels: RealtimeChannels,
    realtime: Option<RealtimeHandle>,
}

mod bootstrap;
mod control;
mod effects;
mod lifecycle;
mod remote;
mod uploads;

/// Compatibility helper for callers that only need a status mapping.
pub fn realtime_phase(status: RealtimeStatus) -> crate::state::ConnectionPhase {
    status.into()
}

/// Default interval for the 60s visible-room safety tick (`docs/04`).
pub const SAFETY_TICK_INTERVAL: Duration = Duration::from_secs(60);
