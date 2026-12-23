use super::*;
use std::collections::HashMap;
use std::sync::Arc;

use crate::realtime::client::control::{ControlCursor, ControlEffect, ControlHub};
use crate::realtime::client::grant::resolve_ws_url;
use crate::realtime::client::transport::{connect_ws, protobuf_endpoint};

#[tokio::test]
async fn control_coalesces_channel_updates_and_close() {
    let initial = RealtimeChannels::new(Some("u1"), ["r1"], [] as [&str; 0]);
    let control = ControlHub::new(initial.clone());
    let mut cursor = ControlCursor::new(control.clone(), initial);
    let handle = RealtimeHandle {
        control: control.clone(),
        join: Arc::new(std::sync::Mutex::new(None)),
    };
    handle.update_channels(RealtimeChannels::new(Some("u1"), ["r2"], [] as [&str; 0]));
    handle.update_channels(RealtimeChannels::new(Some("u1"), ["r3"], [] as [&str; 0]));
    match cursor.next().await {
        ControlEffect::Channels(next) => assert_eq!(next.room_ids, vec!["r3"]),
        other => panic!("unexpected control effect {other:?}"),
    }
    handle.refresh_tokens();
    assert_eq!(cursor.next().await, ControlEffect::Refresh);
    handle.close();
    assert_eq!(cursor.next().await, ControlEffect::Stop);
}

#[test]
fn grant_debug_redacts_tokens() {
    let grant = RealtimeGrant {
        ws_url: "wss://chat.example.test/connection/websocket".into(),
        token: "connection-jwt-secret".into(),
        channel_tokens: HashMap::from([("room:r1".into(), "sub-jwt-secret".into())]),
        expires_at_ms: 123,
    };
    let dbg = format!("{grant:?}");
    assert!(!dbg.contains("connection-jwt-secret"));
    assert!(!dbg.contains("sub-jwt-secret"));
    assert!(dbg.contains("has_token: true"));
    assert!(dbg.contains("channel_token_count: 1"));
}

#[test]
fn resolves_and_validates_grant_ws_url() {
    // Empty grant URL uses the configured fallback.
    assert_eq!(
        resolve_ws_url("", "ws://127.0.0.1:58000/connection/websocket").unwrap(),
        "ws://127.0.0.1:58000/connection/websocket"
    );
    // Same host accepted.
    assert_eq!(
        resolve_ws_url(
            "wss://chat.example.test/ws",
            "wss://chat.example.test/connection/websocket"
        )
        .unwrap(),
        "wss://chat.example.test/ws"
    );
    // Cleartext non-loopback and host mismatch rejected.
    assert!(
        resolve_ws_url(
            "ws://evil.example/ws",
            "ws://127.0.0.1:58000/connection/websocket"
        )
        .is_err()
    );
    assert!(
        resolve_ws_url(
            "wss://evil.example/ws",
            "wss://chat.example.test/connection/websocket"
        )
        .is_err()
    );
    assert!(
        resolve_ws_url(
            "http://chat.example.test/ws",
            "wss://chat.example.test/connection/websocket"
        )
        .is_err()
    );
}

#[tokio::test]
async fn wss_connect_sends_tls_client_hello() {
    use tokio::io::AsyncReadExt;
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let addr = listener.local_addr().unwrap();
    let server = tokio::spawn(async move {
        let (mut socket, _) = listener.accept().await.unwrap();
        let mut buf = [0u8; 32];
        let n = tokio::time::timeout(Duration::from_secs(2), socket.read(&mut buf))
            .await
            .unwrap()
            .unwrap();
        buf[..n].to_vec()
    });
    let url = format!("wss://127.0.0.1:{}/connection/websocket", addr.port());
    let result = tokio::time::timeout(Duration::from_millis(500), connect_ws(&url)).await;
    assert!(result.is_err() || result.unwrap().is_err());
    let hello = tokio::time::timeout(Duration::from_secs(2), server)
        .await
        .unwrap()
        .unwrap();
    assert!(
        hello.len() >= 3 && hello[0] == 0x16 && hello[1] == 0x03,
        "expected TLS ClientHello for wss://, got {hello:?}"
    );
}

#[test]
fn endpoint_negotiation_and_terminal_codes() {
    assert_eq!(
        protobuf_endpoint("ws://127.0.0.1:58000/connection/websocket").unwrap(),
        "ws://127.0.0.1:58000/connection/websocket?cf_protocol=protobuf"
    );
    assert_eq!(
        protobuf_endpoint("wss://chat.example/ws?foo=1").unwrap(),
        "wss://chat.example/ws?foo=1&cf_protocol=protobuf"
    );
    assert!(protobuf_endpoint("http://example").is_err());
    assert!(is_terminal_disconnect_code(3500));
    assert!(is_terminal_disconnect_code(3999));
    assert!(!is_terminal_disconnect_code(3000));
    assert!(is_terminal_disconnect_code(4500));
    assert!(!is_terminal_disconnect_code(4000));
    assert!(!is_terminal_disconnect_code(5000));
}

#[test]
fn grant_conversion_uses_fallback_url_and_channel_tokens() {
    let grant = RealtimeGrant::from_proto(
        proto::GetRealtimeTokenResponse {
            ws_url: String::new(),
            token: "conn".into(),
            channel_tokens: vec![proto::RealtimeChannelToken {
                channel: "room:r1".into(),
                token: "room-jwt".into(),
            }],
            expires_at_ms: 123,
        },
        "ws://fallback/connection/websocket",
    );
    assert_eq!(grant.ws_url, "ws://fallback/connection/websocket");
    assert_eq!(grant.token_for("room:r1"), "room-jwt");
    assert_eq!(grant.token_for("room:r2"), "");
}

// Ensure protocol error type still decodes from wire (used by mock server).
#[test]
fn subscribe_error_reply_round_trip() {
    let reply = Reply {
        id: 2,
        error: Some(ProtoError {
            code: 100,
            message: "bad request".into(),
            temporary: false,
        }),
        ..Default::default()
    };
    let frame = encode_reply_frame(&reply).unwrap();
    let decoded: Vec<Reply> = decode_frame(&frame).unwrap();
    assert_eq!(decoded, vec![reply]);
    let _ = Disconnect::default();
}
