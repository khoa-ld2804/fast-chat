use std::time::{SystemTime, UNIX_EPOCH};

use prost::Message;

use crate::CoreError;
use crate::realtime::protocol::{FrameDecoder, MAX_FRAME_BYTES, encode_delimited};

/// Terminal Centrifuge disconnect ranges: [3500,3999] and [4500,4999].
pub fn is_terminal_disconnect_code(code: u32) -> bool {
    (3500..4000).contains(&code) || (4500..5000).contains(&code)
}

pub(super) fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Decode one length-delimited frame buffer into `Command`/`Reply` messages
/// (test + tooling helper).
pub fn decode_frame<T: Message + Default>(frame: &[u8]) -> Result<Vec<T>, CoreError> {
    let mut decoder = FrameDecoder::new(MAX_FRAME_BYTES);
    decoder
        .feed(frame)?
        .into_iter()
        .map(|bytes| {
            T::decode(bytes.as_slice())
                .map_err(|e| CoreError::Protocol(format!("decode realtime message: {e}")))
        })
        .collect()
}

/// Encode a server-side reply/push frame (used by tests and mock servers).
pub fn encode_reply_frame<T: Message>(message: &T) -> Result<Vec<u8>, CoreError> {
    let mut out = Vec::new();
    encode_delimited(message, &mut out)?;
    Ok(out)
}
