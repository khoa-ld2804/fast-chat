//! Centrifugo v6 client protocol over WebSocket, **binary Protobuf** encoding.
//!
//! Wire contract mirrors `centrifugal/protocol/client.proto` (Centrifugo
//! v6.10.6 in `deploy/compose.yaml`). Frames carry one or more varint
//! length-delimited Protobuf messages (the same framing as
//! `centrifuge-js`'s `ProtobufCodec`). JSON is never used.
//!
//! Only the subset the native chat client needs is defined: connect,
//! subscribe, unsubscribe, ping pong, token refresh, publication pushes,
//! subscribe results and disconnect/error. Field numbers match the protocol
//! schema exactly; this is an external wire protocol, not a parallel chat
//! model.

use prost::Message;

use crate::CoreError;

/// Centrifugo client protocol messages (wire-compatible subset).
pub mod wire {
    use prost::Message;

    #[derive(Clone, PartialEq, Message)]
    pub struct Command {
        #[prost(uint32, tag = "1")]
        pub id: u32,
        #[prost(message, optional, tag = "4")]
        pub connect: Option<ConnectRequest>,
        #[prost(message, optional, tag = "5")]
        pub subscribe: Option<SubscribeRequest>,
        #[prost(message, optional, tag = "6")]
        pub unsubscribe: Option<UnsubscribeRequest>,
        #[prost(message, optional, tag = "14")]
        pub refresh: Option<RefreshRequest>,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct ConnectRequest {
        #[prost(string, tag = "1")]
        pub token: ::prost::alloc::string::String,
        #[prost(bytes = "vec", tag = "2")]
        pub data: ::prost::alloc::vec::Vec<u8>,
        #[prost(string, tag = "4")]
        pub name: ::prost::alloc::string::String,
        #[prost(string, tag = "5")]
        pub version: ::prost::alloc::string::String,
        #[prost(int64, tag = "7")]
        pub flag: i64,
        #[prost(string, tag = "9")]
        pub profile: ::prost::alloc::string::String,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct RefreshRequest {
        #[prost(string, tag = "1")]
        pub token: ::prost::alloc::string::String,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct SubscribeRequest {
        #[prost(string, tag = "1")]
        pub channel: ::prost::alloc::string::String,
        #[prost(string, tag = "2")]
        pub token: ::prost::alloc::string::String,
        #[prost(bool, tag = "3")]
        pub recover: bool,
        #[prost(string, tag = "6")]
        pub epoch: ::prost::alloc::string::String,
        #[prost(uint64, tag = "7")]
        pub offset: u64,
        #[prost(bool, tag = "9")]
        pub positioned: bool,
        #[prost(bool, tag = "10")]
        pub recoverable: bool,
        #[prost(bool, tag = "11")]
        pub join_leave: bool,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct UnsubscribeRequest {
        #[prost(string, tag = "1")]
        pub channel: ::prost::alloc::string::String,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct Reply {
        #[prost(uint32, tag = "1")]
        pub id: u32,
        #[prost(message, optional, tag = "2")]
        pub error: Option<Error>,
        #[prost(message, optional, tag = "4")]
        pub push: Option<Push>,
        #[prost(message, optional, tag = "5")]
        pub connect: Option<ConnectResult>,
        #[prost(message, optional, tag = "6")]
        pub subscribe: Option<SubscribeResult>,
        #[prost(message, optional, tag = "7")]
        pub unsubscribe: Option<UnsubscribeResult>,
        #[prost(message, optional, tag = "14")]
        pub refresh: Option<RefreshResult>,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct Error {
        #[prost(uint32, tag = "1")]
        pub code: u32,
        #[prost(string, tag = "2")]
        pub message: ::prost::alloc::string::String,
        #[prost(bool, tag = "3")]
        pub temporary: bool,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct Push {
        #[prost(int64, tag = "1")]
        pub id: i64,
        #[prost(string, tag = "2")]
        pub channel: ::prost::alloc::string::String,
        #[prost(message, optional, tag = "4")]
        pub pub_: Option<Publication>,
        #[prost(message, optional, tag = "5")]
        pub join: Option<Join>,
        #[prost(message, optional, tag = "6")]
        pub leave: Option<Leave>,
        #[prost(message, optional, tag = "7")]
        pub unsubscribe: Option<Unsubscribe>,
        #[prost(message, optional, tag = "11")]
        pub disconnect: Option<Disconnect>,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct Publication {
        #[prost(bytes = "vec", tag = "4")]
        pub data: ::prost::alloc::vec::Vec<u8>,
        #[prost(uint64, tag = "6")]
        pub offset: u64,
        #[prost(bool, tag = "8")]
        pub delta: bool,
        #[prost(string, tag = "11")]
        pub key: ::prost::alloc::string::String,
        #[prost(bool, tag = "12")]
        pub removed: bool,
        #[prost(string, tag = "14")]
        pub epoch: ::prost::alloc::string::String,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct Join {
        #[prost(message, optional, tag = "1")]
        pub info: Option<ClientInfo>,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct Leave {
        #[prost(message, optional, tag = "1")]
        pub info: Option<ClientInfo>,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct ClientInfo {
        #[prost(string, tag = "1")]
        pub user: ::prost::alloc::string::String,
        #[prost(string, tag = "2")]
        pub client: ::prost::alloc::string::String,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct Unsubscribe {
        #[prost(uint32, tag = "2")]
        pub code: u32,
        #[prost(string, tag = "3")]
        pub reason: ::prost::alloc::string::String,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct Disconnect {
        #[prost(uint32, tag = "1")]
        pub code: u32,
        #[prost(string, tag = "2")]
        pub reason: ::prost::alloc::string::String,
        #[prost(bool, tag = "3")]
        pub reconnect: bool,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct ConnectResult {
        #[prost(string, tag = "1")]
        pub client: ::prost::alloc::string::String,
        #[prost(string, tag = "2")]
        pub version: ::prost::alloc::string::String,
        #[prost(bool, tag = "3")]
        pub expires: bool,
        #[prost(uint32, tag = "4")]
        pub ttl: u32,
        #[prost(uint32, tag = "7")]
        pub ping: u32,
        #[prost(bool, tag = "8")]
        pub pong: bool,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct SubscribeResult {
        #[prost(bool, tag = "1")]
        pub expires: bool,
        #[prost(uint32, tag = "2")]
        pub ttl: u32,
        #[prost(bool, tag = "3")]
        pub recoverable: bool,
        #[prost(string, tag = "6")]
        pub epoch: ::prost::alloc::string::String,
        #[prost(message, repeated, tag = "7")]
        pub publications: ::prost::alloc::vec::Vec<Publication>,
        #[prost(bool, tag = "8")]
        pub recovered: bool,
        #[prost(uint64, tag = "9")]
        pub offset: u64,
        #[prost(bool, tag = "10")]
        pub positioned: bool,
    }

    #[derive(Clone, PartialEq, Message)]
    pub struct UnsubscribeResult {}

    #[derive(Clone, PartialEq, Message)]
    pub struct RefreshResult {
        #[prost(bool, tag = "3")]
        pub expires: bool,
        #[prost(uint32, tag = "4")]
        pub ttl: u32,
    }
}

pub use wire::*;

/// Extra safety over Centrifugo server limits.
pub const MAX_FRAME_BYTES: usize = 8 * 1024 * 1024;

/// Append one varint length-delimited protobuf message.
pub fn encode_delimited<M: Message>(message: &M, out: &mut Vec<u8>) -> Result<(), CoreError> {
    let len = message.encoded_len();
    if len > MAX_FRAME_BYTES {
        return Err(CoreError::Protocol(format!(
            "client message too large: {len} bytes"
        )));
    }
    write_varint(len as u64, out);
    message
        .encode(out)
        .map_err(|e| CoreError::Protocol(format!("encode protocol message: {e}")))
}

/// Encode one client command as a length-delimited frame payload.
pub fn encode_command(command: &Command) -> Result<Vec<u8>, CoreError> {
    let mut out = Vec::with_capacity(command.encoded_len() + 4);
    encode_delimited(command, &mut out)?;
    Ok(out)
}

/// Encode a `Command` as a standalone message (used in tests).
pub fn encode_message<M: Message>(message: &M) -> Vec<u8> {
    message.encode_to_vec()
}

/// Frame decoder: incremental varint length-delimited stream decoder.
///
/// Bytes may be split across WebSocket frames or carry several messages in
/// one frame. The buffer keeps incomplete trailing bytes for the next chunk.
#[derive(Debug, Default)]
pub struct FrameDecoder {
    buffer: Vec<u8>,
    max_message_bytes: usize,
}

impl FrameDecoder {
    pub fn new(max_message_bytes: usize) -> Self {
        Self {
            buffer: Vec::new(),
            max_message_bytes,
        }
    }

    /// Feed bytes from a binary WebSocket frame and collect complete raw
    /// protobuf messages (prefix stripped).
    pub fn feed(&mut self, chunk: &[u8]) -> Result<Vec<Vec<u8>>, CoreError> {
        /// Cap per-frame message count so length-prefix-only frames cannot
        /// amplify into millions of allocations.
        const MAX_MESSAGES_PER_FEED: usize = 4096;
        self.buffer.extend_from_slice(chunk);
        let mut out = Vec::new();
        let mut pos = 0usize;
        loop {
            let varint = match read_varint(&self.buffer[pos..]) {
                Ok(varint) => varint,
                Err(err) => {
                    self.buffer.clear();
                    return Err(err);
                }
            };
            let Some((len, prefix_len)) = varint else {
                break;
            };
            if len > self.max_message_bytes as u64 {
                self.buffer.clear();
                return Err(CoreError::Protocol(format!(
                    "realtime message length {len} exceeds {} bytes",
                    self.max_message_bytes
                )));
            }
            if out.len() >= MAX_MESSAGES_PER_FEED {
                self.buffer.clear();
                return Err(CoreError::Protocol(format!(
                    "realtime frame exceeded {MAX_MESSAGES_PER_FEED} messages"
                )));
            }
            let len = len as usize;
            let total = match prefix_len.checked_add(len) {
                Some(total) => total,
                None => {
                    self.buffer.clear();
                    return Err(CoreError::Protocol(
                        "realtime message length overflow".into(),
                    ));
                }
            };
            if self.buffer.len() - pos < total {
                break;
            }
            let start = pos + prefix_len;
            let message = self.buffer[start..start + len].to_vec();
            pos += total;
            // Keep empty messages: an empty `Reply` is a server ping.
            out.push(message);
        }
        if pos > 0 {
            self.buffer.drain(..pos);
        }
        Ok(out)
    }

    /// Decode all complete messages as protocol replies.
    pub fn feed_replies(&mut self, chunk: &[u8]) -> Result<Vec<Reply>, CoreError> {
        self.feed(chunk)?
            .into_iter()
            .map(|bytes| {
                Reply::decode(bytes.as_slice())
                    .map_err(|e| CoreError::Protocol(format!("decode realtime reply: {e}")))
            })
            .collect()
    }

    pub fn pending_bytes(&self) -> usize {
        self.buffer.len()
    }

    pub fn clear(&mut self) {
        self.buffer.clear();
    }
}

fn write_varint(mut value: u64, out: &mut Vec<u8>) {
    loop {
        let mut byte = (value & 0x7f) as u8;
        value >>= 7;
        if value != 0 {
            byte |= 0x80;
        }
        out.push(byte);
        if value == 0 {
            break;
        }
    }
}

/// Returns `None` when the buffer ends mid-varint (need more bytes).
fn read_varint(buf: &[u8]) -> Result<Option<(u64, usize)>, CoreError> {
    let mut value = 0u64;
    let mut shift = 0u32;
    for (i, &byte) in buf.iter().enumerate() {
        if i >= 10 {
            return Err(CoreError::Protocol("varint too long".into()));
        }
        value |= ((byte & 0x7f) as u64) << shift;
        if byte & 0x80 == 0 {
            return Ok(Some((value, i + 1)));
        }
        shift += 7;
        if shift >= 64 {
            return Err(CoreError::Protocol("varint overflow".into()));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn connect_command() -> Command {
        Command {
            id: 1,
            connect: Some(ConnectRequest {
                token: "jwt-token".into(),
                name: "fast-chat-rune".into(),
                version: "0.0.1".into(),
                ..Default::default()
            }),
            ..Default::default()
        }
    }

    #[test]
    fn frame_decoder_handles_multiple_split_and_incomplete_messages() {
        let connect_payload = encode_message(&connect_command());
        let subscribe_command = Command {
            id: 2,
            subscribe: Some(SubscribeRequest {
                channel: "room:r1".into(),
                token: "sub-jwt".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        let subscribe_payload = encode_message(&subscribe_command);
        let connect = encode_command(&connect_command()).unwrap();
        let subscribe = encode_command(&subscribe_command).unwrap();
        assert_eq!(connect_payload.len() + 1, connect.len());
        let mut frame = connect.clone();
        frame.extend_from_slice(&subscribe);

        let mut decoder = FrameDecoder::new(MAX_FRAME_BYTES);
        // Two complete replies in one WebSocket frame.
        let reply = Reply {
            id: 7,
            error: Some(Error {
                code: 100,
                message: "bad".into(),
                temporary: false,
            }),
            ..Default::default()
        };
        let mut reply_frame = Vec::new();
        encode_delimited(&reply, &mut reply_frame).unwrap();
        encode_delimited(&reply, &mut reply_frame).unwrap();
        let decoded = decoder.feed_replies(&reply_frame).unwrap();
        assert_eq!(decoded, vec![reply.clone(), reply]);

        // An empty Reply (length 0) is a server ping and must not be dropped.
        let pings = decoder.feed_replies(&[0x00]).unwrap();
        assert_eq!(pings, vec![Reply::default()]);

        // Byte-by-byte delivery yields the first message only when complete,
        // then the second after the remaining bytes.
        let mut all = Vec::new();
        let mut completed_at = None;
        for (i, byte) in frame.iter().enumerate() {
            let msgs = decoder.feed(std::slice::from_ref(byte)).unwrap();
            if !msgs.is_empty() && completed_at.is_none() {
                completed_at = Some(i + 1);
                assert_eq!(msgs, vec![connect_payload.clone()]);
            }
            all.extend(msgs);
        }
        assert_eq!(completed_at, Some(connect.len()));
        assert_eq!(all, vec![connect_payload, subscribe_payload]);
        assert_eq!(decoder.pending_bytes(), 0);
    }

    #[test]
    fn frame_decoder_rejects_oversize_and_malformed_varint() {
        let mut decoder = FrameDecoder::new(16);
        let big: Vec<u8> = vec![0xff, 0xff, 0xff, 0x7f, 0];
        assert!(matches!(decoder.feed(&big), Err(CoreError::Protocol(_))));

        let mut decoder = FrameDecoder::new(MAX_FRAME_BYTES);
        let malformed = [0xffu8; 12];
        assert!(matches!(
            decoder.feed(&malformed),
            Err(CoreError::Protocol(_))
        ));
        // Malformed input must not leave poisoned bytes buffered.
        assert_eq!(decoder.pending_bytes(), 0);

        // A frame of tiny/empty records is capped instead of amplifying into
        // millions of allocations.
        let mut decoder = FrameDecoder::new(MAX_FRAME_BYTES);
        let many_empty = vec![0u8; 4097];
        assert!(matches!(
            decoder.feed(&many_empty),
            Err(CoreError::Protocol(_))
        ));
        assert_eq!(decoder.pending_bytes(), 0);
        // Exactly the cap is still accepted.
        let mut decoder = FrameDecoder::new(MAX_FRAME_BYTES);
        assert_eq!(decoder.feed(&vec![0u8; 4096]).unwrap().len(), 4096);
    }

    #[test]
    fn replies_and_publications_decode_from_real_wire_bytes() {
        let reply = Reply {
            id: 0,
            push: Some(Push {
                channel: "room:r1".into(),
                pub_: Some(Publication {
                    data: vec![1, 2, 3],
                    offset: 42,
                    ..Default::default()
                }),
                ..Default::default()
            }),
            ..Default::default()
        };
        let bytes = encode_message(&reply);
        let decoded = Reply::decode(bytes.as_slice()).unwrap();
        let push = decoded.push.unwrap();
        assert_eq!(push.channel, "room:r1");
        let publication = push.pub_.unwrap();
        assert_eq!(publication.offset, 42);
        assert_eq!(publication.data, vec![1, 2, 3]);
        assert!(!publication.delta);
    }

    #[test]
    fn connect_result_and_disconnect_fields_round_trip() {
        let result = ConnectResult {
            client: "c1".into(),
            version: "6.10.6".into(),
            expires: true,
            ttl: 600,
            ping: 25,
            pong: true,
        };
        let decoded = ConnectResult::decode(encode_message(&result).as_slice()).unwrap();
        assert_eq!(decoded, result);
        let disc = Disconnect {
            code: 3500,
            reason: "shutdown".into(),
            reconnect: true,
        };
        let decoded = Disconnect::decode(encode_message(&disc).as_slice()).unwrap();
        assert_eq!(decoded, disc);
    }
}
