//! Serializable auth/session/security domain models mirroring
//! `proto/chat/v1/chat.proto` AuthService/SessionService shapes.

mod security;
mod types;
#[cfg(test)]
mod tests;

pub use security::*;
pub use types::*;
