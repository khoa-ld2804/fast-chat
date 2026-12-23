//! Real-backend chat/messaging domain for the Rune native client.
//!
//! ## Modules
//! - [`limits`] — contract limits / client-side validation mirrors.
//! - [`upload`] — attachment validation, upload state machine, streaming HTTP
//!   presigned PUT with progress/cancel/retry.
//! - [`backend`] — typed RPC facade over `chat.v1` Room/Message/Attachment/
//!   Workspace/Realtime services (`ChatRpc`).
//! - [`state`] — deterministic reducer (`MessagingState` + `Action` + `Effect`)
//!   over the shared `chat_core::store::ChatStore`.
//! - [`service`] — async effect executor + realtime worker spawn + upload tasks.
//! - [`markdown`] — safe dependency-free Markdown parser + Rune renderer.
//! - [`view`] — responsive Rune Chat screen using `chat_ui` tokens/primitives.
//!
//! ## Wiring summary
//! ```ignore
//! // 1) Create state/service after the auth token is set on ChatRpc.
//! let mut state = MessagingState::new();
//! let mut service = MessagingService::new(rpc.clone(), config.clone());
//! service.bootstrap(&mut state).await;                // GetMe -> workspaces -> rooms
//! let mut rt_rx = service.spawn_realtime(&config);    // Centrifugo binary protobuf
//!
//! // 2) In the app's async loop, apply realtime updates and pump effects:
//! while let Some(update) = rt_rx.recv().await {
//!     state.apply_realtime_update(update);
//!     service.pump(&mut state).await;
//! }
//!
//! // 3) Implement MessagingHost for the shell AppState and call:
//! let el = chat_messaging::view(&app_state, &tokens, compact);
//! ```
//!
//! RPC mapping (all real calls, no mock/seed defaults):
//! - `WorkspaceService.{ListWorkspaces,SelectWorkspace}`
//! - `RoomService.{ListRooms,GetRoom,CreateRoom,JoinRoom,LeaveRoom,MarkRead,GetReadStates}`
//! - `MessageService.{GetHistory,SendMessage,EditMessage,DeleteMessage,ToggleMessageReaction,PinMessage}`
//! - `AttachmentService.{CreateUpload,CompleteUpload}` + presigned HTTP PUT to RustFS
//! - `SessionService.GetMe`
//! - `RealtimeService.{SendTyping,GetPresence,GetRealtimeToken}` + Centrifugo
//!   `room:<id>` / `user:<id>` events applied through `ChatStore`.

pub mod backend;
pub mod limits;
pub mod markdown;
pub mod service;
pub mod state;
#[cfg(test)]
mod state_tests;
pub mod upload;
pub mod view;

pub use backend::{HistoryPage, MessagingBackend, MsgResult, RoomDiscovery};
pub use service::{
    EffectContext, MessagingService, RemoteEffectOutcome, SAFETY_TICK_INTERVAL,
};
pub use state::{
    Action, ConnectionPhase, Effect, HistoryState, MessagingError, MessagingState, error_text,
};
pub use upload::{
    ProgressFn, UploadControl, UploadError, UploadItem, UploadResult, UploadStage, put_upload,
    queue_picked_files,
};
pub use view::{MessagingHost, flush_effects, peek_effects, view, view_pane};
