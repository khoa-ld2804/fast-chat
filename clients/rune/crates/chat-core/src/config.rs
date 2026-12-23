//! Native client configuration with defaults matching `deploy/compose.yaml`.

use std::time::Duration;

/// Default Go core ConnectRPC/gRPC HTTP/2 endpoint (host port `58080`).
pub const DEFAULT_CORE_URL: &str = "http://127.0.0.1:58080";
/// Default Centrifugo WebSocket endpoint (host port `58000`).
pub const DEFAULT_CENTRIFUGO_URL: &str = "ws://127.0.0.1:58000/connection/websocket";
/// Default RustFS S3 endpoint (host port `59000`, presigned URL host).
pub const DEFAULT_RUSTFS_URL: &str = "http://127.0.0.1:59000";

/// Realtime client tuning (Centrifugo binary Protobuf).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RealtimeConfig {
    /// Fallback WebSocket URL when `GetRealtimeToken.ws_url` is empty.
    pub ws_url: String,
    /// Connect/subscribe RPC deadline.
    pub connect_timeout: Duration,
    /// Refresh token this long before `expires_at_ms`.
    pub token_refresh_margin: Duration,
    /// Initial reconnect backoff.
    pub reconnect_initial: Duration,
    /// Maximum reconnect backoff.
    pub reconnect_max: Duration,
    /// Client SDK name sent in `ConnectRequest.name`.
    pub client_name: String,
    /// Client SDK version sent in `ConnectRequest.version`.
    pub client_version: String,
    /// Inbound frame safety cap for one WebSocket binary frame.
    pub max_frame_bytes: usize,
    /// Bounded update queue between the realtime worker and UI (clamped to
    /// at least 1). Status/presence updates coalesce when full; events,
    /// subscriptions, disconnects and errors apply backpressure instead of
    /// being dropped.
    pub update_channel_capacity: usize,
}

impl Default for RealtimeConfig {
    fn default() -> Self {
        Self {
            ws_url: DEFAULT_CENTRIFUGO_URL.to_owned(),
            connect_timeout: Duration::from_secs(10),
            token_refresh_margin: super::DEFAULT_TOKEN_REFRESH_MARGIN,
            reconnect_initial: Duration::from_millis(250),
            reconnect_max: Duration::from_secs(30),
            client_name: "fast-chat-rune".to_owned(),
            client_version: env!("CARGO_PKG_VERSION").to_owned(),
            max_frame_bytes: 8 * 1024 * 1024,
            update_channel_capacity: 256,
        }
    }
}

/// Endpoint + timeout configuration for the native client.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppConfig {
    /// Core URL without trailing slash, e.g. `http://127.0.0.1:58080` for a
    /// local dev core; non-loopback endpoints must use `https://`.
    pub core_url: String,
    /// Presigned RustFS public endpoint (upload URLs are minted by core);
    /// non-loopback endpoints must use `https://`.
    pub rustfs_url: String,
    /// Default gRPC deadline for unary calls.
    pub rpc_timeout: Duration,
    /// TCP + HTTP/2 connect timeout.
    pub connect_timeout: Duration,
    pub realtime: RealtimeConfig,
}

impl Default for AppConfig {
    fn default() -> Self {
        Self {
            core_url: DEFAULT_CORE_URL.to_owned(),
            rustfs_url: DEFAULT_RUSTFS_URL.to_owned(),
            // Tight upper bound per docs/02 §5; callers shorten further per RPC.
            rpc_timeout: Duration::from_secs(5),
            connect_timeout: Duration::from_secs(10),
            realtime: RealtimeConfig::default(),
        }
    }
}

impl AppConfig {
    /// Read endpoint overrides from runtime or build-time environment:
    /// `CHAT_CORE_URL` / `FASTCHAT_CORE_URL` (runtime wins), plus
    /// `CHAT_CENTRIFUGO_URL`/`FASTCHAT_CENTRIFUGO_URL` and
    /// `CHAT_RUSTFS_URL`/`FASTCHAT_RUSTFS_URL`. The `FASTCHAT_*` values are also
    /// baked into mobile builds where runtime environment variables are absent.
    pub fn from_env() -> Self {
        let mut cfg = Self::default();
        if let Some(url) = option_env!("FASTCHAT_CORE_URL") {
            cfg.core_url = normalize_http_url(url);
        }
        if let Some(url) = option_env!("FASTCHAT_CENTRIFUGO_URL") {
            cfg.realtime.ws_url = url.trim().to_owned();
        }
        if let Some(url) = option_env!("FASTCHAT_RUSTFS_URL") {
            cfg.rustfs_url = normalize_http_url(url);
        }
        if let Ok(url) = env_override("CHAT_CORE_URL", "FASTCHAT_CORE_URL") {
            cfg.core_url = normalize_http_url(&url);
        }
        if let Ok(url) = env_override("CHAT_CENTRIFUGO_URL", "FASTCHAT_CENTRIFUGO_URL") {
            cfg.realtime.ws_url = url.trim().to_owned();
        }
        if let Ok(url) = env_override("CHAT_RUSTFS_URL", "FASTCHAT_RUSTFS_URL") {
            cfg.rustfs_url = normalize_http_url(&url);
        }
        cfg
    }

    /// Normalize endpoints and reject malformed core URLs.
    pub fn validate(&self) -> Result<(), crate::CoreError> {
        validate_http_url("core_url", &self.core_url)?;
        validate_http_url("rustfs_url", &self.rustfs_url)?;
        validate_ws_url("realtime.ws_url", &self.realtime.ws_url)?;
        Ok(())
    }

    /// Normalize all endpoint fields in place (trim slashes/whitespace).
    pub fn normalized(mut self) -> Self {
        self.core_url = normalize_http_url(&self.core_url);
        self.rustfs_url = normalize_http_url(&self.rustfs_url);
        self.realtime.ws_url = self.realtime.ws_url.trim().to_owned();
        self
    }
}

fn env_override(primary: &str, fallback: &str) -> Result<String, std::env::VarError> {
    std::env::var(primary).or_else(|_| std::env::var(fallback))
}

fn normalize_http_url(url: &str) -> String {
    url.trim().trim_end_matches('/').to_owned()
}

/// Tailscale WireGuard hosts: CGNAT IPv4 `100.64.0.0/10`, MagicDNS `*.ts.net`,
/// and Tailscale ULA IPv6 `fd7a:115c:a1e0::/48`. Tailnet HTTP/WS is still
/// encrypted by WireGuard, so mobile dev builds may use plaintext schemes here.
fn is_tailnet_host(parsed: &url::Url) -> bool {
    match parsed.host() {
        Some(url::Host::Domain(host)) => host
            .trim_end_matches('.')
            .to_ascii_lowercase()
            .ends_with(".ts.net"),
        Some(url::Host::Ipv4(addr)) => {
            let [first, second, _, _] = addr.octets();
            first == 100 && (64..=127).contains(&second)
        }
        Some(url::Host::Ipv6(addr)) => {
            let segments = addr.segments();
            segments[0] == 0xfd7a && segments[1] == 0x115c && segments[2] == 0xa1e0
        }
        None => false,
    }
}

/// Validate an authenticated core/RustFS base URL. Non-loopback endpoints
/// must use `https://` so bearer tokens never travel in plaintext, except for
/// loopback or Tailscale WireGuard hosts (CGNAT / `.ts.net` / Tailscale ULA).
fn validate_http_url(field: &str, url: &str) -> Result<(), crate::CoreError> {
    let parsed = url::Url::parse(url)
        .map_err(|e| crate::CoreError::Config(format!("{field} is not a valid URL: {e}")))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(crate::CoreError::Config(format!(
            "{field} must use https:// (or loopback http:// for local development), got {url:?}"
        )));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(crate::CoreError::Config(format!(
            "{field} must not contain credentials"
        )));
    }
    if parsed.host().is_none() {
        return Err(crate::CoreError::Config(format!(
            "{field} is missing a host"
        )));
    }
    if parsed.scheme() == "http" && !is_loopback_host(&parsed) && !is_tailnet_host(&parsed) {
        return Err(crate::CoreError::Config(format!(
            "{field} must use https:// for non-loopback, non-tailnet hosts, got {url:?}"
        )));
    }
    Ok(())
}

fn is_loopback_host(parsed: &url::Url) -> bool {
    match parsed.host() {
        Some(url::Host::Domain(host)) => {
            let host = host.trim_end_matches('.');
            host.eq_ignore_ascii_case("localhost")
                || host
                    .to_ascii_lowercase()
                    .strip_suffix(".localhost")
                    .is_some_and(|prefix| !prefix.is_empty())
        }
        Some(url::Host::Ipv4(addr)) => addr.is_loopback(),
        Some(url::Host::Ipv6(addr)) => addr.is_loopback(),
        None => false,
    }
}

/// Validate a realtime WebSocket URL: `wss://` anywhere (TLS required for
/// non-loopback hosts); plaintext `ws://` only for loopback or Tailscale hosts.
pub(crate) fn validate_ws_url(field: &str, url: &str) -> Result<url::Url, crate::CoreError> {
    let parsed = url::Url::parse(url)
        .map_err(|e| crate::CoreError::Config(format!("{field} is not a valid URL: {e}")))?;
    if !matches!(parsed.scheme(), "ws" | "wss") {
        return Err(crate::CoreError::Config(format!(
            "{field} must use ws:// or wss://, got {url:?}"
        )));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(crate::CoreError::Config(format!(
            "{field} must not contain credentials"
        )));
    }
    if parsed.host().is_none() {
        return Err(crate::CoreError::Config(format!(
            "{field} is missing a host"
        )));
    }
    if parsed.scheme() == "ws" && !is_loopback_host(&parsed) && !is_tailnet_host(&parsed) {
        return Err(crate::CoreError::Config(format!(
            "{field} must use wss:// for non-loopback, non-tailnet hosts, got {url:?}"
        )));
    }
    Ok(parsed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_match_compose_ports() {
        let cfg = AppConfig::default();
        cfg.validate().unwrap();
        assert!(cfg.core_url.ends_with(":58080"));
        assert!(cfg.realtime.ws_url.contains(":58000"));
        assert!(cfg.realtime.ws_url.ends_with("/connection/websocket"));
        assert!(cfg.rustfs_url.ends_with(":59000"));
    }

    #[test]
    fn normalized_trims_and_validation_rejects_bad_urls() {
        let cfg = AppConfig {
            core_url: " http://127.0.0.1:58080/ ".into(),
            ..AppConfig::default()
        }
        .normalized();
        assert_eq!(cfg.core_url, "http://127.0.0.1:58080");
        cfg.validate().unwrap();

        let bad = AppConfig {
            core_url: "127.0.0.1:58080".into(),
            ..AppConfig::default()
        };
        assert!(matches!(bad.validate(), Err(crate::CoreError::Config(_))));

        // Plaintext ws:// is only allowed on loopback hosts.
        let remote_ws = AppConfig {
            realtime: RealtimeConfig {
                ws_url: "ws://chat.example.test/connection/websocket".into(),
                ..RealtimeConfig::default()
            },
            ..AppConfig::default()
        };
        assert!(matches!(
            remote_ws.validate(),
            Err(crate::CoreError::Config(_))
        ));
        let remote_wss = AppConfig {
            realtime: RealtimeConfig {
                ws_url: "wss://chat.example.test/connection/websocket".into(),
                ..RealtimeConfig::default()
            },
            ..AppConfig::default()
        };
        remote_wss.validate().unwrap();
        let userinfo = AppConfig {
            realtime: RealtimeConfig {
                ws_url: "wss://user:pass@chat.example.test/ws".into(),
                ..RealtimeConfig::default()
            },
            ..AppConfig::default()
        };
        assert!(matches!(
            userinfo.validate(),
            Err(crate::CoreError::Config(_))
        ));
    }

    #[test]
    fn plaintext_http_only_on_loopback_and_https_anywhere() {
        for host in [
            "127.0.0.1",
            "127.1.2.3",
            "[::1]",
            "localhost",
            "api.localhost",
        ] {
            for field in ["core", "rustfs"] {
                let cfg = if field == "core" {
                    AppConfig {
                        core_url: format!("http://{host}:58080"),
                        ..AppConfig::default()
                    }
                } else {
                    AppConfig {
                        rustfs_url: format!("http://{host}:59000"),
                        ..AppConfig::default()
                    }
                };
                cfg.validate().unwrap_or_else(|e| {
                    panic!("{field} loopback http {host} rejected: {e}");
                });
            }
        }

        for url in [
            "http://chat.example.test:58080",
            "http://10.0.0.5:58080",
            "http://169.254.1.1:58080",
        ] {
            let core = AppConfig {
                core_url: url.into(),
                ..AppConfig::default()
            };
            assert!(
                matches!(core.validate(), Err(crate::CoreError::Config(_))),
                "core {url} should be rejected"
            );
            let rustfs = AppConfig {
                rustfs_url: url.replace("58080", "59000"),
                ..AppConfig::default()
            };
            assert!(
                matches!(rustfs.validate(), Err(crate::CoreError::Config(_))),
                "rustfs should be rejected"
            );
        }

        for url in ["https://chat.example.test", "https://127.0.0.1:58080"] {
            let cfg = AppConfig {
                core_url: url.into(),
                rustfs_url: "https://s3.example.test".into(),
                ..AppConfig::default()
            };
            cfg.validate().unwrap();
        }

        for host in [
            "100.64.0.1",
            "100.117.199.126",
            "100.127.255.254",
            "fedora-plasma.tail4c4b2f.ts.net",
            "[fd7a:115c:a1e0::1]",
        ] {
            let cfg = AppConfig {
                core_url: format!("http://{host}:58080"),
                rustfs_url: format!("http://{host}:59000"),
                realtime: RealtimeConfig {
                    ws_url: format!("ws://{host}:58000/connection/websocket"),
                    ..RealtimeConfig::default()
                },
                ..AppConfig::default()
            };
            cfg.validate()
                .unwrap_or_else(|e| panic!("tailnet http/ws {host} rejected: {e}"));
        }

        for host in ["100.63.255.255", "100.128.0.1", "not-tailnet.ts.net.evil"] {
            let cfg = AppConfig {
                core_url: format!("http://{host}:58080"),
                ..AppConfig::default()
            };
            assert!(
                matches!(cfg.validate(), Err(crate::CoreError::Config(_))),
                "non-tailnet {host} should be rejected"
            );
        }

        let credentials = AppConfig {
            core_url: "https://user:pass@chat.example.test".into(),
            ..AppConfig::default()
        };
        assert!(matches!(
            credentials.validate(),
            Err(crate::CoreError::Config(_))
        ));
    }
}
