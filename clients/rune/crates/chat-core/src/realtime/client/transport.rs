use futures_util::{SinkExt, StreamExt};
use tokio::net::TcpStream;
use tokio_tungstenite::tungstenite::Message as WsMessage;
use tokio_tungstenite::tungstenite::client::ClientRequestBuilder;
use tokio_tungstenite::tungstenite::http::Uri;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

use crate::CoreError;
use crate::config::RealtimeConfig;
use crate::realtime::protocol::{
    Command, ConnectRequest, ConnectResult, FrameDecoder, MAX_FRAME_BYTES, Reply, encode_command,
};

use super::SUBPROTOCOL;
use super::grant::RealtimeGrant;

pub(super) type Ws = WebSocketStream<MaybeTlsStream<TcpStream>>;

pub(super) async fn connect_ws(ws_url: &str) -> Result<Ws, CoreError> {
    let url = protobuf_endpoint(ws_url)?;
    let uri: Uri = url
        .parse()
        .map_err(|e| CoreError::Config(format!("invalid realtime ws url {url:?}: {e}")))?;
    let request = ClientRequestBuilder::new(uri).with_sub_protocol(SUBPROTOCOL);
    let (ws, response) = connect_async(request)
        .await
        .map_err(|e| CoreError::Transport(format!("realtime websocket connect: {e}")))?;
    // Server should select the protobuf subprotocol; if it selected a
    // different one (e.g. JSON), fail fast instead of misdecoding frames.
    if let Some(selected) = response
        .headers()
        .get("sec-websocket-protocol")
        .and_then(|v| v.to_str().ok())
    {
        if !selected.eq_ignore_ascii_case(SUBPROTOCOL) {
            return Err(CoreError::Protocol(format!(
                "server selected unsupported realtime subprotocol {selected:?}"
            )));
        }
    }
    Ok(ws)
}

/// Append `cf_protocol=protobuf` (same negotiation as centrifuge-js).
pub(super) fn protobuf_endpoint(ws_url: &str) -> Result<String, CoreError> {
    let ws_url = if ws_url.is_empty() {
        return Err(CoreError::Config("realtime ws_url is empty".into()));
    } else {
        ws_url.trim()
    };
    crate::config::validate_ws_url("realtime ws_url", ws_url)?;
    if ws_url
        .split(['?', '&'])
        .any(|part| part == "cf_protocol=protobuf")
    {
        return Ok(ws_url.to_owned());
    }
    let sep = if ws_url.contains('?') { '&' } else { '?' };
    Ok(format!("{ws_url}{sep}cf_protocol=protobuf"))
}

pub(super) async fn send_command(ws: &mut Ws, command: &Command) -> Result<(), CoreError> {
    let bytes = encode_command(command)?;
    ws.send(WsMessage::binary(bytes))
        .await
        .map_err(|e| CoreError::Transport(format!("realtime send: {e}")))
}

pub(super) async fn send_pong(ws: &mut Ws) -> Result<(), CoreError> {
    // Empty Command (id 0, no request) is the protocol pong.
    send_command(ws, &Command::default()).await
}

pub(super) async fn handshake(
    mut ws: Ws,
    config: &RealtimeConfig,
    grant: &RealtimeGrant,
) -> Result<(Ws, ConnectResult), CoreError> {
    let connect_id = 1;
    send_command(
        &mut ws,
        &Command {
            id: connect_id,
            connect: Some(ConnectRequest {
                token: grant.token.clone(),
                name: config.client_name.clone(),
                version: config.client_version.clone(),
                profile: "native".into(),
                ..Default::default()
            }),
            ..Default::default()
        },
    )
    .await?;

    let mut decoder = FrameDecoder::new(MAX_FRAME_BYTES.min(config.max_frame_bytes));
    loop {
        let Some(frame) = ws.next().await else {
            return Err(CoreError::Transport(
                "realtime websocket closed during handshake".into(),
            ));
        };
        let frame = frame.map_err(|e| CoreError::Transport(format!("realtime read: {e}")))?;
        match frame {
            WsMessage::Binary(data) => {
                for reply in decoder.feed_replies(&data)? {
                    if reply.id == connect_id {
                        if let Some(error) = reply.error {
                            return Err(CoreError::Realtime {
                                code: error.code,
                                message: error.message,
                                temporary: error.temporary,
                            });
                        }
                        if let Some(result) = reply.connect {
                            return Ok((ws, result));
                        }
                        return Err(CoreError::Protocol(
                            "connect reply missing ConnectResult".into(),
                        ));
                    }
                    if let Some(push) = &reply.push {
                        // Server should not push before connect completes;
                        // surface disconnect errors immediately.
                        if let Some(disc) = &push.disconnect {
                            return Err(CoreError::Realtime {
                                code: disc.code,
                                message: disc.reason.clone(),
                                temporary: false,
                            });
                        }
                    }
                    if is_empty_reply(&reply) {
                        // Ping before ConnectResult is unexpected; answer pong
                        // defensively only when the server asks for it.
                        send_pong(&mut ws).await?;
                    }
                }
            }
            WsMessage::Ping(payload) => {
                ws.send(WsMessage::Pong(payload))
                    .await
                    .map_err(|e| CoreError::Transport(format!("realtime pong: {e}")))?;
            }
            WsMessage::Pong(_) => {}
            WsMessage::Close(frame) => {
                let reason = frame
                    .map(|f| f.reason.to_string())
                    .unwrap_or_else(|| "closed".into());
                return Err(CoreError::Transport(format!(
                    "realtime websocket closed during handshake: {reason}"
                )));
            }
            WsMessage::Text(_) => {
                return Err(CoreError::Protocol(
                    "realtime server sent a text frame; expected binary Protobuf".into(),
                ));
            }
            WsMessage::Frame(_) => {}
        }
    }
}

pub(super) fn is_empty_reply(reply: &Reply) -> bool {
    reply.id == 0
        && reply.error.is_none()
        && reply.push.is_none()
        && reply.connect.is_none()
        && reply.subscribe.is_none()
        && reply.unsubscribe.is_none()
        && reply.refresh.is_none()
}
