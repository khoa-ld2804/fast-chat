//! Forum domain types, proto-aligned limits and validation.
//!
//! Contract: `proto/chat/v1/chat.proto` (ForumService, ForumPost,
//! ForumComment, forum enums) and `docs/10-limits-and-errors.md` §3.5.

mod enums;
mod models;
#[cfg(test)]
mod tests;
mod validation;

pub use enums::*;
pub use models::*;
pub use validation::*;
