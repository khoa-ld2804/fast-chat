//! Auth/security backend seam + real tonic implementation over `ChatRpc`.
//!
//! `RpcAuthBackend` calls `chat.v1.AuthService` and `chat.v1.SessionService`
//! through [`chat_core::ChatRpc`]. The `Send + Sync` trait lets the Rune
//! controller run requests off the UI thread (latest-wins worker pool) and
//! unit tests substitute an in-memory backend.

mod contract;
mod rpc;

pub use contract::AuthBackend;
pub use rpc::RpcAuthBackend;
