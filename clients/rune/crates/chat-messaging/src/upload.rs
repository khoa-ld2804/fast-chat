//! Attachment upload state machine + real HTTP/1.1 presigned PUT to RustFS.
//!
//! Flow mirrors the web client (`data/uploads/upload.ts`):
//! `CreateUpload` -> presigned HTTP PUT (progress/cancel/retry) ->
//! `CompleteUpload` -> ready `Attachment` with a short-lived `download_url`.
//!
//! The PUT transport is a small streaming HTTP/1.1 client over
//! `tokio::net::TcpStream`, upgraded with rustls for `https://` presigned
//! URLs (production object storage / CDN endpoints). Plain `http://` is only
//! permitted for loopback development hosts; other schemes, credentials in
//! URLs and non-loopback plaintext destinations fail fast with
//! [`UploadError::UnsupportedScheme`] / [`UploadError::Protocol`].

mod item;
#[cfg(test)]
mod tests;
mod tls;
mod transport;
mod types;

pub use item::UploadItem;
pub use transport::put_upload;
pub use types::{ProgressFn, UploadControl, UploadError, UploadResult, UploadStage};

use crate::limits::MAX_ATTACHMENTS_PER_MESSAGE;

/// Convenience: validate a batch of picked files against the per-message
/// attachment cap and construct [`UploadItem`]s.
pub fn queue_picked_files(
    room_id: &str,
    existing_count: usize,
    picked: &[chat_platform::PickedFile],
    next_local_id: &mut impl FnMut() -> String,
) -> Vec<Result<UploadItem, &'static str>> {
    let mut remaining = MAX_ATTACHMENTS_PER_MESSAGE.saturating_sub(existing_count);
    picked
        .iter()
        .map(|file| {
            if remaining == 0 {
                return Err("attachments_invalid");
            }
            match UploadItem::from_picked(next_local_id(), room_id, file) {
                Ok(item) => {
                    remaining -= 1;
                    Ok(item)
                }
                Err(code) => Err(code),
            }
        })
        .collect()
}
