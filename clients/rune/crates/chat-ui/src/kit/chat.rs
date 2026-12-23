//! Chat-domain components: message bubbles (own/other, reply, reactions,
//! thread, pending/failed/deleted/pinned), composer shell, chat header and
//! typing indicator.

mod bubble;
mod chrome;

pub use bubble::{MessageBubble, MessageStatus, Reaction, ReplyPreview, ThreadRef};
pub use chrome::{Composer, chat_header, day_divider, typing_indicator};
