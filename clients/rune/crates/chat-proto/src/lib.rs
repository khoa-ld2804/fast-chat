//! Shared protobuf contract generated from `proto/chat/v1/*.proto`.
//!
//! - Messages/enums: `prost` types under [`chat::v1`].
//! - Clients: `tonic` gRPC clients under each service module
//!   (e.g. [`chat::v1::auth_service_client::AuthServiceClient`]).
//!
//! Wire compatibility: ConnectRPC/Connect-go servers expose the same gRPC
//! protocol on the same h2c endpoint, so tonic clients work against the Go
//! core (`cmd/core`) without hand-written parallel models.

pub mod chat {
    pub mod v1 {
        include!(concat!(env!("OUT_DIR"), "/chat.v1.rs"));
    }
}

pub use chat::v1;

/// Package name shared with the Go core and web generated code.
pub const PROTO_PACKAGE: &str = "chat.v1";
