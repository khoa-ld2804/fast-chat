//! Rune view for Documents: sidebar room/folder tree + read/edit/preview
//! Markdown workspace. Desktop split layout (tree + page), mobile stacked.
//!
//! Uses only `chat_ui` tokens/primitives. Edit binds Rune `TextEdit` fields
//! (`title_edit`, `body_edit`); selecting a room updates `DocumentTree`'s
//! `selected_id` for the controller to load via `GetDocument`. History/sharing
//! panels are intentionally absent: no proto RPCs exist for them.

mod content;
mod host;
mod pane;
mod render;

pub(crate) use content::{plain_markdown, rich_markdown};
pub use host::{DocumentHost, DocumentWorkspace};
pub use render::view;
