//! Tonic gRPC clients for every service in `proto/chat/v1`.
//!
//! The Go core serves ConnectRPC via `connect-go` on a single h2c listener
//! (`:58080`). `connect-go` also serves the standard gRPC protocol on that
//! endpoint, so tonic's HTTP/2 gRPC client speaks to the same backend without
//! hand-written models or a proxy.
//!
//! Auth: opaque session tokens are attached as `authorization: Bearer <token>`
//! request metadata through [`AuthInterceptor`]. Call [`ChatRpc::set_token`]
//! after login/restore; all clients created by [`ChatRpc`] observe the update.

use std::sync::{Arc, RwLock};
use std::time::Duration;

use chat_proto::v1;
use tonic::metadata::MetadataValue;
use tonic::service::interceptor::InterceptedService;
use tonic::transport::{Channel, Endpoint};
use tonic::{Request, Status};

use crate::config::AppConfig;
use crate::{CoreError, SessionManager};

/// Per-RPC deadline defaults from docs/02 §5. Always attach a deadline with
/// [`ChatRpc::with_timeout`] (or `Request::set_timeout`); the endpoint default
/// is only an upper bound.
pub mod timeouts {
    use std::time::Duration;

    /// Session RPCs.
    pub const SESSION: Duration = Duration::from_secs(1);
    /// Commands and PM mutations.
    pub const COMMAND: Duration = Duration::from_secs(2);
    /// Non-credential auth RPCs.
    pub const AUTH: Duration = Duration::from_secs(3);
    /// Auth credential RPCs (Argon2).
    pub const AUTH_CREDENTIAL: Duration = Duration::from_secs(5);
    /// History/search/reads/uploads.
    pub const READ: Duration = Duration::from_secs(5);
}

/// Shared bearer-token slot read by every RPC. `Debug` redacts the token.
#[derive(Clone, Default)]
pub struct AuthInterceptor {
    token: Arc<RwLock<Option<String>>>,
}

impl std::fmt::Debug for AuthInterceptor {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        let token = read_token(&self.token);
        f.debug_struct("AuthInterceptor")
            .field("has_token", &token.is_some())
            .field("token_len", &token.as_ref().map_or(0, String::len))
            .finish()
    }
}

fn read_token(slot: &RwLock<Option<String>>) -> Option<String> {
    slot.read().unwrap_or_else(|e| e.into_inner()).clone()
}

impl AuthInterceptor {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_token(&self, token: Option<String>) {
        *self.token.write().unwrap_or_else(|e| e.into_inner()) = token.filter(|t| !t.is_empty());
    }

    pub fn token(&self) -> Option<String> {
        read_token(&self.token)
    }
}

impl tonic::service::Interceptor for AuthInterceptor {
    fn call(&mut self, mut request: Request<()>) -> Result<Request<()>, Status> {
        if let Some(token) = self.token() {
            let value = MetadataValue::try_from(format!("Bearer {token}"))
                .map_err(|_| Status::unauthenticated("invalid session token format"))?;
            request.metadata_mut().insert("authorization", value);
        }
        Ok(request)
    }
}

/// Authenticated channel type handed to generated tonic clients.
pub type AuthedChannel = InterceptedService<Channel, AuthInterceptor>;

/// Process-wide persistent HTTP/2 RPC channel + auth interceptor.
///
/// Cheap to clone (channel and token slot are `Arc`-backed). Keep one per app
/// process; all service client accessors share the connection.
#[derive(Clone)]
pub struct ChatRpc {
    channel: Channel,
    auth: AuthInterceptor,
    rpc_timeout: Duration,
}

impl ChatRpc {
    /// Connect eagerly to the Go core (h2c for `http://`, TLS for `https://`).
    pub async fn connect(config: &AppConfig) -> Result<Self, CoreError> {
        let endpoint = Self::endpoint(config)?;
        let channel = tokio::time::timeout(config.connect_timeout, endpoint.connect())
            .await
            .map_err(|_| CoreError::Transport("core connect timed out".into()))?
            .map_err(|e| CoreError::Transport(e.to_string()))?;
        Ok(Self {
            channel,
            auth: AuthInterceptor::new(),
            rpc_timeout: config.rpc_timeout,
        })
    }

    /// Create a lazy channel (connects on first RPC). Useful for tests and UI
    /// boot before the core is reachable; failures surface on first call.
    pub fn connect_lazy(config: &AppConfig) -> Result<Self, CoreError> {
        let endpoint = Self::endpoint(config)?
            .connect_timeout(config.connect_timeout)
            .timeout(config.rpc_timeout);
        Ok(Self {
            channel: endpoint.connect_lazy(),
            auth: AuthInterceptor::new(),
            rpc_timeout: config.rpc_timeout,
        })
    }

    /// Wrap an already-built channel (tests / custom transports).
    pub fn from_channel(channel: Channel, rpc_timeout: Duration) -> Self {
        Self {
            channel,
            auth: AuthInterceptor::new(),
            rpc_timeout,
        }
    }

    fn endpoint(config: &AppConfig) -> Result<Endpoint, CoreError> {
        config.validate()?;
        let mut endpoint = Endpoint::from_shared(config.core_url.clone())
            .map_err(|e| CoreError::Config(format!("core_url: {e}")))?
            .timeout(config.rpc_timeout)
            .connect_timeout(config.connect_timeout)
            .tcp_keepalive(Some(Duration::from_secs(30)))
            .http2_keep_alive_interval(Duration::from_secs(20))
            .keep_alive_timeout(Duration::from_secs(10))
            .keep_alive_while_idle(true);
        // `Endpoint::from_shared` does not auto-attach TLS in tonic 0.14;
        // without this explicit config https:// would fail (or, without the
        // tls feature compiled, silently send plaintext).
        if config.core_url.starts_with("https://") {
            endpoint = endpoint
                .tls_config(
                    tonic::transport::ClientTlsConfig::new()
                        .with_enabled_roots()
                        .timeout(config.connect_timeout),
                )
                .map_err(|e| CoreError::Config(format!("core_url TLS: {e}")))?;
        }
        Ok(endpoint)
    }

    pub fn channel(&self) -> Channel {
        self.channel.clone()
    }

    pub fn rpc_timeout(&self) -> Duration {
        self.rpc_timeout
    }

    /// Attach a per-call deadline (clamped to the channel upper bound).
    pub fn with_timeout<T>(&self, mut request: Request<T>, timeout: Duration) -> Request<T> {
        request.set_timeout(timeout.min(self.rpc_timeout));
        request
    }

    /// Update the bearer token for all subsequent RPCs (`None` clears).
    pub fn set_token(&self, token: Option<String>) {
        self.auth.set_token(token);
    }

    /// Mirror the token from [`SessionManager`].
    pub fn sync_session(&self, session: &SessionManager) {
        self.auth.set_token(session.token());
    }

    pub fn token(&self) -> Option<String> {
        self.auth.token()
    }

    pub fn auth(&self) -> v1::auth_service_client::AuthServiceClient<AuthedChannel> {
        v1::auth_service_client::AuthServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn session(&self) -> v1::session_service_client::SessionServiceClient<AuthedChannel> {
        v1::session_service_client::SessionServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn room(&self) -> v1::room_service_client::RoomServiceClient<AuthedChannel> {
        v1::room_service_client::RoomServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn message(&self) -> v1::message_service_client::MessageServiceClient<AuthedChannel> {
        v1::message_service_client::MessageServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn forum(&self) -> v1::forum_service_client::ForumServiceClient<AuthedChannel> {
        v1::forum_service_client::ForumServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn document(&self) -> v1::document_service_client::DocumentServiceClient<AuthedChannel> {
        v1::document_service_client::DocumentServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn attachment(
        &self,
    ) -> v1::attachment_service_client::AttachmentServiceClient<AuthedChannel> {
        v1::attachment_service_client::AttachmentServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn push(&self) -> v1::push_service_client::PushServiceClient<AuthedChannel> {
        v1::push_service_client::PushServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn workspace(&self) -> v1::workspace_service_client::WorkspaceServiceClient<AuthedChannel> {
        v1::workspace_service_client::WorkspaceServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn search(&self) -> v1::search_service_client::SearchServiceClient<AuthedChannel> {
        v1::search_service_client::SearchServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn project(&self) -> v1::project_service_client::ProjectServiceClient<AuthedChannel> {
        v1::project_service_client::ProjectServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }

    pub fn realtime(&self) -> v1::realtime_service_client::RealtimeServiceClient<AuthedChannel> {
        v1::realtime_service_client::RealtimeServiceClient::with_interceptor(
            self.channel.clone(),
            self.auth.clone(),
        )
    }
}

impl std::fmt::Debug for ChatRpc {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ChatRpc")
            .field("rpc_timeout", &self.rpc_timeout)
            .field("has_token", &self.auth.token().is_some())
            .finish()
    }
}

/// Convert any tonic status into [`CoreError`] (decoding ErrorInfo details).
pub fn map_status(status: Status) -> CoreError {
    CoreError::from_status(status)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tonic::service::Interceptor;

    #[test]
    fn interceptor_attaches_bearer_and_can_clear() {
        let mut auth = AuthInterceptor::new();
        let req = auth.call(Request::new(())).unwrap();
        assert!(req.metadata().get("authorization").is_none());

        auth.set_token(Some("ct1_secret".into()));
        let req = auth.call(Request::new(())).unwrap();
        assert_eq!(
            req.metadata()
                .get("authorization")
                .unwrap()
                .to_str()
                .unwrap(),
            "Bearer ct1_secret"
        );

        auth.set_token(Some(String::new()));
        assert!(auth.token().is_none());
    }

    #[tokio::test]
    async fn debug_redacts_tokens_and_timeout_helper_clamps() {
        let auth = AuthInterceptor::new();
        auth.set_token(Some("ct1_top_secret".into()));
        let dbg = format!("{auth:?}");
        assert!(!dbg.contains("ct1_top_secret"));
        assert!(dbg.contains("has_token: true"));
        assert!(dbg.contains("token_len: 14"));

        let rpc = ChatRpc::connect_lazy(&AppConfig::default()).unwrap();
        rpc.set_token(Some("ct1_top_secret".into()));
        let dbg = format!("{rpc:?}");
        assert!(!dbg.contains("ct1_top_secret"));

        let req = rpc.with_timeout(Request::new(()), Duration::from_secs(60));
        let value = req
            .metadata()
            .get("grpc-timeout")
            .unwrap()
            .to_str()
            .unwrap();
        let req2 = rpc.with_timeout(Request::new(()), Duration::from_secs(1));
        let value2 = req2
            .metadata()
            .get("grpc-timeout")
            .unwrap()
            .to_str()
            .unwrap();
        assert_ne!(value, value2);
    }

    #[tokio::test]
    async fn https_endpoint_sends_tls_client_hello_not_plaintext() {
        use tokio::io::AsyncReadExt;
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let (tx, rx) = tokio::sync::oneshot::channel();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 32];
            let n = tokio::time::timeout(Duration::from_secs(2), socket.read(&mut buf))
                .await
                .unwrap()
                .unwrap();
            let _ = tx.send(buf[..n].to_vec());
            // Leave the connection open without completing TLS so connect fails.
            tokio::time::sleep(Duration::from_millis(800)).await;
        });
        let cfg = AppConfig {
            core_url: format!("https://{addr}"),
            connect_timeout: Duration::from_millis(400),
            ..AppConfig::default()
        };
        assert!(ChatRpc::connect(&cfg).await.is_err());
        let hello = tokio::time::timeout(Duration::from_secs(2), rx)
            .await
            .unwrap()
            .unwrap();
        // TLS record header: handshake (0x16) + version 0x03 0x01/0x03.
        assert!(
            hello.len() >= 3 && hello[0] == 0x16 && hello[1] == 0x03,
            "expected TLS ClientHello, got {hello:?}"
        );
        server.await.unwrap();
    }

    #[tokio::test]
    async fn lazy_client_builds_for_default_core_url() {
        let rpc = ChatRpc::connect_lazy(&AppConfig::default()).unwrap();
        rpc.set_token(Some("ct1_x".into()));
        assert!(rpc.token().is_some());
        // All generated service clients are constructible from one channel.
        let _ = rpc.auth();
        let _ = rpc.session();
        let _ = rpc.room();
        let _ = rpc.message();
        let _ = rpc.forum();
        let _ = rpc.document();
        let _ = rpc.attachment();
        let _ = rpc.push();
        let _ = rpc.workspace();
        let _ = rpc.search();
        let _ = rpc.project();
        let _ = rpc.realtime();
    }

    #[test]
    fn rejects_invalid_config() {
        let cfg = AppConfig {
            core_url: "not a url".into(),
            ..AppConfig::default()
        };
        assert!(matches!(
            ChatRpc::connect_lazy(&cfg),
            Err(CoreError::Config(_))
        ));
    }
}
