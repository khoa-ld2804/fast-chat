use super::*;
use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::Ordering;

use futures_util::{SinkExt, StreamExt};
use prost::Message;
use tokio::sync::{Notify, mpsc};
use tokio_tungstenite::tungstenite::Message as WsMessage;

use crate::CoreError;
use crate::config::RealtimeConfig;
use crate::proto;
use crate::realtime::client::control::UpdateSink;
use crate::realtime::client::protocol::now_ms;
use crate::realtime::client::worker::stop_on_terminal_error;
use crate::realtime::event::RealtimeEvent;
use crate::realtime::protocol::{
    Command, ConnectResult, Disconnect, Error as ProtoError, FrameDecoder, MAX_FRAME_BYTES,
    Publication, Push, Reply, SubscribeResult,
};
use tokio::net::TcpListener;
use tokio_tungstenite::accept_hdr_async;
use tokio_tungstenite::tungstenite::handshake::server::{
    Request as HandshakeRequest, Response as HandshakeResponse,
};

struct TestServer {
    url: String,
    handle: tokio::task::JoinHandle<()>,
}

async fn start_mock_centrifugo() -> TestServer {
    let listener = TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let handle = tokio::spawn(async move {
        let (stream, _) = listener.accept().await.unwrap();
        let mut ws = accept_hdr_async(
            stream,
            |_req: &HandshakeRequest, mut resp: HandshakeResponse| {
                resp.headers_mut().insert(
                    "sec-websocket-protocol",
                    "centrifuge-protobuf".parse().unwrap(),
                );
                Ok(resp)
            },
        )
        .await
        .unwrap();
        let mut decoder = FrameDecoder::new(MAX_FRAME_BYTES);

        // 1. Connect command.
        let frame = loop {
            match ws.next().await.unwrap().unwrap() {
                WsMessage::Binary(data) => break data,
                _ => continue,
            }
        };
        let commands: Vec<Command> = decoder
            .feed(&frame)
            .unwrap()
            .into_iter()
            .map(|b| Command::decode(b.as_slice()).unwrap())
            .collect();
        assert_eq!(commands.len(), 1);
        let connect = commands[0].connect.as_ref().unwrap();
        assert_eq!(commands[0].id, 1);
        assert_eq!(connect.token, "conn-jwt");
        assert_eq!(connect.name, "fast-chat-rune");
        let connect_reply = Reply {
            id: 1,
            connect: Some(ConnectResult {
                client: "client-1".into(),
                version: "6.10.6".into(),
                expires: true,
                ttl: 600,
                ping: 25,
                pong: true,
            }),
            ..Default::default()
        };
        ws.send(WsMessage::binary(
            encode_reply_frame(&connect_reply).unwrap(),
        ))
        .await
        .unwrap();

        // 2. Two subscribe commands (user + room).
        let mut seen_subs = Vec::new();
        while seen_subs.len() < 2 {
            let frame = match ws.next().await.unwrap().unwrap() {
                WsMessage::Binary(data) => data,
                WsMessage::Ping(p) => {
                    ws.send(WsMessage::Pong(p)).await.unwrap();
                    continue;
                }
                _ => continue,
            };
            for bytes in decoder.feed(&frame).unwrap() {
                let cmd = Command::decode(bytes.as_slice()).unwrap();
                if let Some(sub) = cmd.subscribe {
                    assert_eq!(sub.token, format!("sub-{}", sub.channel));
                    seen_subs.push(sub.channel.clone());
                    let reply = Reply {
                        id: cmd.id,
                        subscribe: Some(SubscribeResult {
                            recoverable: false,
                            epoch: "epoch-1".into(),
                            offset: 7,
                            ..Default::default()
                        }),
                        ..Default::default()
                    };
                    ws.send(WsMessage::binary(encode_reply_frame(&reply).unwrap()))
                        .await
                        .unwrap();
                }
            }
        }
        assert_eq!(seen_subs, vec!["user:u1", "room:r1"]);

        // 3. Server ping as an empty Reply; expect empty Command pong.
        ws.send(WsMessage::binary(vec![0u8])).await.unwrap();
        let frame = loop {
            match ws.next().await.unwrap().unwrap() {
                WsMessage::Binary(data) => break data,
                _ => continue,
            }
        };
        let pongs: Vec<Command> = decoder
            .feed(&frame)
            .unwrap()
            .into_iter()
            .map(|b| Command::decode(b.as_slice()).unwrap())
            .collect();
        assert_eq!(pongs, vec![Command::default()]);

        // 4. Publish a RoomEvent push on room:r1.
        let event = proto::RoomEvent {
            version: 1,
            room_id: "r1".into(),
            room_seq: 5,
            r#type: proto::EventType::MessageCreated as i32,
            committed_at_ms: 1000,
            payload: Some(proto::room_event::Payload::Message(proto::Message {
                id: "m1".into(),
                room_id: "r1".into(),
                room_seq: 5,
                text: "hello native".into(),
                ..Default::default()
            })),
        };
        let push_reply = Reply {
            id: 0,
            push: Some(Push {
                channel: "room:r1".into(),
                pub_: Some(Publication {
                    data: event.encode_to_vec(),
                    offset: 8,
                    ..Default::default()
                }),
                ..Default::default()
            }),
            ..Default::default()
        };
        ws.send(WsMessage::binary(encode_reply_frame(&push_reply).unwrap()))
            .await
            .unwrap();

        // Wait for the client to close.
        let _ = tokio::time::timeout(Duration::from_secs(2), async {
            while let Some(Ok(msg)) = ws.next().await {
                if matches!(msg, WsMessage::Close(_)) {
                    break;
                }
            }
        })
        .await;
    });
    TestServer {
        url: format!("ws://127.0.0.1:{port}/connection/websocket"),
        handle,
    }
}

#[tokio::test]
async fn connects_subscribes_pongs_and_decodes_binary_protobuf_publication() {
    let server = start_mock_centrifugo().await;
    let ws_url = server.url.clone();
    let grant_url = ws_url.clone();
    let (handle, mut updates) = spawn_realtime(
        RealtimeConfig::default(),
        RealtimeChannels::new(Some("u1"), ["r1"], [] as [&str; 0]),
        move |rooms, projects| {
            let url = grant_url.clone();
            async move {
                assert_eq!(rooms, vec!["r1".to_string()]);
                assert!(projects.is_empty());
                let mut channel_tokens = HashMap::new();
                channel_tokens.insert("user:u1".into(), "sub-user:u1".into());
                channel_tokens.insert("room:r1".into(), "sub-room:r1".into());
                Ok(RealtimeGrant {
                    ws_url: url,
                    token: "conn-jwt".into(),
                    channel_tokens,
                    expires_at_ms: now_ms() + 600_000,
                })
            }
        },
    );

    let mut saw_connected = false;
    let mut saw_subscribed = false;
    let mut saw_room_event = false;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    while !(saw_connected && saw_subscribed && saw_room_event) {
        let update = tokio::time::timeout_at(deadline, updates.recv())
            .await
            .expect("realtime update timed out")
            .expect("worker closed early");
        match update {
            RealtimeUpdate::Connected { client_id, .. } => {
                assert_eq!(client_id, "client-1");
                saw_connected = true;
            }
            RealtimeUpdate::Subscribed {
                channel, offset, ..
            } => {
                if channel == "room:r1" {
                    assert_eq!(offset, 7);
                    saw_subscribed = true;
                }
            }
            RealtimeUpdate::Publication { channel, event } => {
                assert_eq!(channel, "room:r1");
                match event {
                    RealtimeEvent::Room(room_event) => {
                        assert_eq!(room_event.room_seq, 5);
                        assert_eq!(room_event.room_id, "r1");
                        if let Some(proto::room_event::Payload::Message(message)) =
                            room_event.payload
                        {
                            assert_eq!(message.text, "hello native");
                            saw_room_event = true;
                        }
                    }
                    other => panic!("unexpected event {other:?}"),
                }
            }
            RealtimeUpdate::Error(err) => panic!("unexpected realtime error: {err}"),
            _ => {}
        }
    }

    handle.close();
    tokio::time::timeout(Duration::from_secs(2), server.handle)
        .await
        .expect("mock server did not exit")
        .unwrap();
}

fn test_update_sink(capacity: usize) -> (UpdateSink, RealtimeUpdateReceiver) {
    let space = Arc::new(Notify::new());
    let (tx, rx) = mpsc::channel(capacity);
    (
        UpdateSink::new(tx, space.clone()),
        RealtimeUpdateReceiver { rx, space },
    )
}

#[tokio::test]
async fn terminal_errors_stop_and_emit_disconnected_no_reconnect() {
    let (sink, mut rx) = test_update_sink(8);
    let terminal = CoreError::Realtime {
        code: 3500,
        message: "shutdown".into(),
        temporary: false,
    };
    assert!(stop_on_terminal_error(&terminal, &sink).await);
    assert!(matches!(rx.try_recv().unwrap(), RealtimeUpdate::Error(_)));
    match rx.try_recv().unwrap() {
        RealtimeUpdate::Disconnected {
            code,
            will_reconnect,
            ..
        } => {
            assert_eq!(code, Some(3500));
            assert!(!will_reconnect);
        }
        other => panic!("unexpected update {other:?}"),
    }
    let temp = CoreError::Realtime {
        code: 3500,
        message: "shutdown".into(),
        temporary: true,
    };
    assert!(!stop_on_terminal_error(&temp, &sink).await);
    let retry = CoreError::Realtime {
        code: 3000,
        message: "restart".into(),
        temporary: false,
    };
    assert!(!stop_on_terminal_error(&retry, &sink).await);
}

#[tokio::test]
async fn bounded_update_sink_coalesces_safe_and_backpressures_critical() {
    let (sink, mut rx) = test_update_sink(1);
    // Status fills the single slot, a second status is coalesced away.
    sink.send(RealtimeUpdate::Status(RealtimeStatus::Connecting))
        .await;
    sink.send(RealtimeUpdate::Status(RealtimeStatus::Connected))
        .await;
    assert_eq!(sink.coalesced.load(Ordering::Relaxed), 1);
    assert!(matches!(
        rx.try_recv().unwrap(),
        RealtimeUpdate::Status(RealtimeStatus::Connecting)
    ));

    // A critical update fills the slot; the next critical update waits
    // instead of being dropped, while a coalescible one is still dropped.
    sink.send(RealtimeUpdate::Error(CoreError::Transport("one".into())))
        .await;
    let second_send = sink.send(RealtimeUpdate::Error(CoreError::Transport("two".into())));
    tokio::pin!(second_send);
    assert!(
        tokio::time::timeout(Duration::from_millis(30), &mut second_send)
            .await
            .is_err(),
        "critical update must apply backpressure when the queue is full"
    );
    sink.send(RealtimeUpdate::PresenceInvalidated {
        channel: "room:r1".into(),
    })
    .await;
    assert_eq!(sink.coalesced.load(Ordering::Relaxed), 2);

    match rx.recv().await.unwrap() {
        RealtimeUpdate::Error(CoreError::Transport(msg)) => assert_eq!(msg, "one"),
        other => panic!("unexpected update {other:?}"),
    }
    tokio::time::timeout(Duration::from_secs(1), &mut second_send)
        .await
        .expect("critical update should enqueue once a slot frees");
    match rx.recv().await.unwrap() {
        RealtimeUpdate::Error(CoreError::Transport(msg)) => assert_eq!(msg, "two"),
        other => panic!("unexpected update {other:?}"),
    }
}

mod grant;
