use rune::{Color, El, col, el, icon, row, text};

use super::super::data::{AvatarSize, avatar};
use super::super::style::{Radius, Style};
use crate::icons;

/* ------------------------------ message bubble --------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum MessageStatus {
    Sent,
    Pending,
    Failed,
    Deleted,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReplyPreview {
    pub author: String,
    pub text: String,
    pub key: Option<String>,
}

impl ReplyPreview {
    pub fn new(author: impl Into<String>, text: impl Into<String>) -> Self {
        Self {
            author: author.into(),
            text: text.into(),
            key: None,
        }
    }

    /// Attach a stable Rune key to the reply quote when it is rendered.
    pub fn keyed(mut self, key: impl Into<String>) -> Self {
        self.key = Some(key.into());
        self
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reaction {
    pub emoji: String,
    pub count: u32,
    pub mine: bool,
}

impl Reaction {
    pub fn new(emoji: impl Into<String>, count: u32, mine: bool) -> Self {
        Self {
            emoji: emoji.into(),
            count,
            mine,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThreadRef {
    pub count: u32,
    pub last_at: Option<String>,
    pub unread: bool,
}

impl ThreadRef {
    pub fn new(count: u32) -> Self {
        Self {
            count,
            last_at: None,
            unread: false,
        }
    }

    pub fn last_at(mut self, last_at: impl Into<String>) -> Self {
        self.last_at = Some(last_at.into());
        self
    }

    pub fn unread(mut self, unread: bool) -> Self {
        self.unread = unread;
        self
    }
}

/// Message bubble builder. Mirrors the web `MessageBubble` / Penpot Own +
/// Other-theme message master. Bubbles use the same uniform 16 px radius.
pub struct MessageBubble {
    author: String,
    initials: String,
    time: String,
    text: String,
    own: bool,
    compact: bool,
    pinned: bool,
    edited: bool,
    status: MessageStatus,
    reply: Option<ReplyPreview>,
    reactions: Vec<Reaction>,
    thread: Option<ThreadRef>,
    extra: Vec<El>,
    content: Option<El>,
    below: Option<El>,
}

impl MessageBubble {
    pub fn new(
        author: impl Into<String>,
        initials: impl Into<String>,
        time: impl Into<String>,
        body: impl Into<String>,
    ) -> Self {
        Self {
            author: author.into(),
            initials: initials.into(),
            time: time.into(),
            text: body.into(),
            own: false,
            compact: false,
            pinned: false,
            edited: false,
            status: MessageStatus::Sent,
            reply: None,
            reactions: Vec::new(),
            thread: None,
            extra: Vec::new(),
            content: None,
            below: None,
        }
    }

    pub fn own(mut self, own: bool) -> Self {
        self.own = own;
        self
    }

    pub fn compact(mut self, compact: bool) -> Self {
        self.compact = compact;
        self
    }

    pub fn pinned(mut self, pinned: bool) -> Self {
        self.pinned = pinned;
        self
    }

    pub fn edited(mut self, edited: bool) -> Self {
        self.edited = edited;
        self
    }

    pub fn status(mut self, status: MessageStatus) -> Self {
        self.status = status;
        self
    }

    pub fn pending(self) -> Self {
        self.status(MessageStatus::Pending)
    }

    pub fn failed(self) -> Self {
        self.status(MessageStatus::Failed)
    }

    pub fn deleted(self) -> Self {
        self.status(MessageStatus::Deleted)
    }

    pub fn reply(mut self, author: impl Into<String>, text: impl Into<String>) -> Self {
        self.reply = Some(ReplyPreview::new(author, text));
        self
    }

    pub fn reaction(mut self, emoji: impl Into<String>, count: u32, mine: bool) -> Self {
        self.reactions.push(Reaction::new(emoji, count, mine));
        self
    }

    pub fn thread(mut self, thread: ThreadRef) -> Self {
        self.thread = Some(thread);
        self
    }

    pub fn extra(mut self, child: El) -> Self {
        self.extra.push(child);
        self
    }

    /// Replace the plain text body with caller-rendered content (rich
    /// markdown, attachments) while keeping the kit bubble chrome.
    pub fn content(mut self, child: El) -> Self {
        self.content = Some(child);
        self
    }

    /// Pass a prebuilt full reply preview (including an optional Rune key).
    pub fn reply_preview(mut self, reply: ReplyPreview) -> Self {
        self.reply = Some(reply);
        self
    }

    /// Append caller-owned rows below the bubble (action bars, hover tools).
    pub fn below(mut self, child: El) -> Self {
        self.below = Some(child);
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let own = self.own;
        let max_bubble = if s.is_compact() { 316.0 } else { 420.0 };
        let bubble_fill = if own {
            t.bubble_mine_bg
        } else {
            t.bubble_other_bg
        };
        let bubble_fg = if own {
            t.bubble_mine_fg
        } else {
            t.bubble_other_fg
        };

        // --- bubble body ---
        // Web parity: uniform 16 px rounded bubbles (no speech tail).
        let mut bubble = col()
            .gap(6.0)
            .px(14.0)
            .py(9.0)
            .fill(bubble_fill)
            .radius(if s.is_compact() { 14.0 } else { 16.0 });

        if self.status == MessageStatus::Deleted {
            bubble = bubble.child(
                row()
                    .items_center()
                    .gap(6.0)
                    .child(icon(icons::X, 13.0).color(t.text_tertiary))
                    .child(
                        text("This message was deleted".to_string())
                            .font(s.ui(12.0, 400.0))
                            .color(t.text_tertiary),
                    ),
            );
        } else {
            if let Some(reply) = &self.reply {
                let (rb_bg, rb_border) = if own {
                    (bubble_fill.mix(bubble_fg, 0.14), bubble_fg.alpha(0.30))
                } else {
                    (s.surface_1, s.border_subtle)
                };
                let rp = col()
                    .w_full()
                    .gap(1.0)
                    .padding(7.0)
                    .fill(rb_bg)
                    .border(1.0, rb_border)
                    .child(
                        text(reply.author.clone())
                            .font(s.display(12.5, 640.0))
                            .color(if own { bubble_fg } else { t.accent_text })
                            .truncate(),
                    )
                    .child(
                        text(reply.text.clone())
                            .font(s.ui(12.0, 400.0))
                            .color(if own {
                                bubble_fg.alpha(0.9)
                            } else {
                                t.text_secondary
                            })
                            .wrap(),
                    );
                let rp = if let Some(key) = reply.key.clone() {
                    rp.key(key)
                } else {
                    rp
                };
                bubble = bubble.child(s.radius(rp, Radius::Md));
            }
            if let Some(content) = &self.content {
                bubble = bubble.child(content.clone());
            } else {
                bubble = bubble.child(
                    text(self.text.clone())
                        .font(s.ui(13.5, 400.0))
                        .color(bubble_fg)
                        .wrap(),
                );
            }
            for child in &self.extra {
                bubble = bubble.child(child.clone());
            }
        }

        // Web parity: other bubbles carry a solid border-subtle hairline, own
        // bubbles sit on the accent fill without an outline. Deleted tombstones
        // use a dashed border-subtle outline.
        let bubble = if self.status == MessageStatus::Deleted {
            bubble.border(1.0, t.border_subtle).border_dash(5.0, 4.0)
        } else if own {
            bubble
        } else {
            bubble.border(1.0, t.border_subtle)
        };
        let bubble = bubble.max_w(max_bubble);

        // --- reactions / thread / delivery status ---
        let mut below: Option<El> = None;
        if !self.reactions.is_empty() {
            let mut reacts = row().gap(4.0).flex_wrap();
            for reaction in &self.reactions {
                let chip_bg = if reaction.mine {
                    t.accent_soft
                } else {
                    s.surface_2
                };
                let chip_fg = if reaction.mine {
                    t.accent_text
                } else {
                    t.text_secondary
                };
                let chip = row()
                    .h(24.0)
                    .px(8.0)
                    .gap(4.0)
                    .center()
                    .fill(chip_bg)
                    .border(
                        1.0,
                        if reaction.mine {
                            t.accent_border
                        } else {
                            Color::TRANSPARENT
                        },
                    )
                    .child(
                        text(reaction.emoji.clone())
                            .font(s.ui(11.5, 400.0))
                            .color(t.text_primary),
                    )
                    .child(
                        text(reaction.count.to_string())
                            .font(s.mono(10.0, 500.0))
                            .color(chip_fg),
                    );
                reacts = reacts.child(s.radius(chip, Radius::Sm));
            }
            below = Some(
                below
                    .unwrap_or_else(|| col().gap(4.0).max_w(max_bubble).min_w(0.0))
                    .child(reacts),
            );
        }
        if let Some(thread) = &self.thread {
            let replies = if thread.count == 1 {
                "1 reply".to_string()
            } else {
                format!("{} replies", thread.count)
            };
            let mut tr = row()
                .role("button")
                .label(replies.clone())
                .gap(5.0)
                .px(7.0)
                .h(26.0)
                .items_center()
                .hover(t.surface_2)
                .child(icon(icons::MESSAGE_SQUARE, 13.0).color(t.text_secondary))
                .child(text(replies).font(s.ui(12.0, 500.0)).color(t.accent_text));
            if let Some(last) = &thread.last_at {
                tr = tr.child(
                    text(format!("last {last}"))
                        .font(s.mono(9.5, 400.0))
                        .color(t.text_secondary),
                );
            }
            if thread.unread {
                tr = tr.child(el().size(6.0, 6.0).radius(3.0).fill(t.accent));
            }
            let tr = s.radius(tr, Radius::Sm);
            below = Some(
                below
                    .unwrap_or_else(|| col().gap(4.0).max_w(max_bubble).min_w(0.0))
                    .child(tr),
            );
        }
        match self.status {
            MessageStatus::Pending => {
                let note = text("Sending…".to_string())
                    .font(s.mono_label())
                    .color(t.text_tertiary);
                below = Some(
                    below
                        .unwrap_or_else(|| col().gap(4.0).max_w(max_bubble).min_w(0.0))
                        .child(note),
                );
            }
            MessageStatus::Failed => {
                let note = row()
                    .gap(4.0)
                    .items_center()
                    .child(el().size(6.0, 6.0).radius(3.0).fill(t.danger))
                    .child(
                        text("Not delivered · tap to retry".to_string())
                            .font(s.mono_label())
                            .color(t.danger),
                    );
                below = Some(
                    below
                        .unwrap_or_else(|| col().gap(4.0).max_w(max_bubble).min_w(0.0))
                        .child(note),
                );
            }
            _ => {}
        }

        if let Some(custom) = &self.below {
            below = Some(match below {
                Some(existing) => existing.child(custom.clone()),
                None => custom.clone(),
            });
        }

        // --- author/meta header ---
        let mut block = col().gap(3.0).min_w(0.0).max_w(max_bubble);
        if !self.compact {
            if own {
                let mut meta = row().items_center().gap(5.0);
                if self.pinned {
                    meta = meta.child(pinned_tag(s));
                }
                meta = meta.child(
                    text(self.time.clone())
                        .font(s.mono_label())
                        .color(t.text_tertiary),
                );
                meta = meta.child(
                    text(self.author.to_uppercase())
                        .font(s.mono(9.0, 500.0))
                        .color(t.text_tertiary),
                );
                if self.edited {
                    meta = meta.child(
                        text("EDITED".to_string())
                            .font(s.mono(9.0, 500.0))
                            .color(t.text_tertiary),
                    );
                }
                block = block.child(row().w_full().justify_end().child(meta));
            } else {
                let mut meta = row().w_full().items_center().gap(6.0);
                if self.pinned {
                    meta = meta.child(pinned_tag(s));
                }
                meta = meta.child(
                    text(self.author.clone())
                        .font(s.display(13.5, 620.0))
                        .color(t.text_primary)
                        .truncate(),
                );
                meta = meta.child(
                    text(self.time.clone())
                        .font(s.mono(9.5, 400.0))
                        .color(t.text_tertiary),
                );
                if self.edited {
                    meta = meta.child(
                        text("(edited)".to_string())
                            .font(s.mono_label())
                            .color(t.text_tertiary),
                    );
                }
                block = block.child(meta);
            }
        }
        let block = block.child(bubble);
        let block = if let Some(below) = below {
            block.child(below)
        } else {
            block
        };

        // --- outer row with avatar for other-authored messages ---
        if own {
            row()
                .w_full()
                .items_start()
                .justify_end()
                .child(block.items_end())
        } else {
            let mut r = row().w_full().items_start().gap(8.0);
            if self.compact {
                r = r.child(el().w(32.0));
            } else {
                r = r.child(avatar(
                    s,
                    self.initials.clone(),
                    AvatarSize::Md,
                    None,
                    false,
                ));
            }
            r.child(block.grow(1.0).min_w(0.0))
        }
    }
}

fn pinned_tag(s: &Style) -> El {
    row()
        .gap(3.0)
        .items_center()
        .child(icon(icons::PIN, 11.0).color(s.accent_text))
        .child(
            text("Pinned".to_string())
                .font(s.mono(9.0, 500.0))
                .color(s.accent_text),
        )
}
