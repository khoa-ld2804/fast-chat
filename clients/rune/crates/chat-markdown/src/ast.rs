/// Legacy guard retained for source compatibility; `parse_markdown` no longer
/// silently truncates input — callers validate surface limits before parsing.
pub const MAX_MARKDOWN_INPUT: usize = 20_000;
pub const MAX_INLINE_DEPTH: usize = 8;
/// Maximum nested blockquote/list recursion; deeper blocks render as plain text.
pub const MAX_BLOCK_DEPTH: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkSafety {
    Secure,
    Insecure,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LinkClassification {
    Link { href: String, safety: LinkSafety },
    Blocked { reason: &'static str },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Inline {
    Text(String),
    Strong(Vec<Inline>),
    Emphasis(Vec<Inline>),
    Strikethrough(Vec<Inline>),
    Code(String),
    Link {
        href: String,
        safety: LinkSafety,
        children: Vec<Inline>,
        label: String,
    },
    Break,
    Mention(String),
    Channel(String),
    Emoji {
        shortcode: String,
        text: String,
    },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ListItem {
    pub blocks: Vec<Block>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Block {
    Paragraph {
        inlines: Vec<Inline>,
    },
    Heading {
        level: u8,
        inlines: Vec<Inline>,
    },
    Code {
        lang: Option<String>,
        code: String,
    },
    Blockquote {
        blocks: Vec<Block>,
    },
    List {
        ordered: bool,
        start: u32,
        items: Vec<ListItem>,
    },
    ThematicBreak,
}

#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct MarkdownDocument {
    pub blocks: Vec<Block>,
}
