use rune::{Color, El, col, el, icon, row, text};

use super::super::data::{AvatarSize, avatar, meta_text};
use super::super::style::{BorderKind, Radius, Style, Tone};
use super::voting::{VoteRail, VoteState};
use crate::icons;

pub(super) static TRASH: rune::Icon = rune::Icon {
    name: "kit-trash",
    view: 24.0,
    body: r#"<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M3 6h18"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M8 6V4h8v2"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M19 6l-1 14H6L5 6"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M10 11v5M14 11v5"/>"#,
};

pub(super) static CHECK_CIRCLE: rune::Icon = rune::Icon {
    name: "kit-check-circle",
    view: 24.0,
    body: r#"<circle fill="none" stroke="currentColor" stroke-width="2" cx="12" cy="12" r="9"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="m8.5 12.5 2.5 2.5 4.5-5"/>"#,
};

/* -------------------------------- comments -------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum CommentVariant {
    TopLevel,
    Nested,
    DepthCapped,
    Best,
    Collapsed,
    Deleted,
}

impl CommentVariant {
    pub const ALL: [CommentVariant; 6] = [
        CommentVariant::TopLevel,
        CommentVariant::Nested,
        CommentVariant::DepthCapped,
        CommentVariant::Best,
        CommentVariant::Collapsed,
        CommentVariant::Deleted,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            CommentVariant::TopLevel => "top-level",
            CommentVariant::Nested => "nested",
            CommentVariant::DepthCapped => "depth-capped",
            CommentVariant::Best => "best",
            CommentVariant::Collapsed => "collapsed",
            CommentVariant::Deleted => "deleted",
        }
    }
}

/// Recursive forum comment row with vote rail, collapse state, resolved/best
/// marker, tombstone and depth-capped "continue thread" affordance.
#[derive(Debug, Clone)]
pub struct Comment {
    author: String,
    initials: String,
    time: String,
    body: String,
    variant: CommentVariant,
    depth: u8,
    score: i32,
    vote: VoteState,
    hidden_replies: u32,
    resolved: bool,
}

impl Comment {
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
            body: body.into(),
            variant: CommentVariant::TopLevel,
            depth: 1,
            score: 0,
            vote: VoteState::Neutral,
            hidden_replies: 0,
            resolved: false,
        }
    }

    pub fn variant(mut self, variant: CommentVariant) -> Self {
        self.variant = variant;
        self
    }

    /// Tree depth starting at 1 (top level); indentation caps at depth 4.
    pub fn depth(mut self, depth: u8) -> Self {
        self.depth = depth.max(1);
        self
    }

    pub fn score(mut self, score: i32) -> Self {
        self.score = score;
        self
    }

    pub fn vote(mut self, vote: VoteState) -> Self {
        self.vote = vote;
        self
    }

    pub fn hidden_replies(mut self, hidden: u32) -> Self {
        self.hidden_replies = hidden;
        self
    }

    /// Resolved thread/best-answer accent on the thread line and marker.
    pub fn resolved(mut self, resolved: bool) -> Self {
        self.resolved = resolved;
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let best = self.variant == CommentVariant::Best || self.resolved;
        let deleted = self.variant == CommentVariant::Deleted;
        let collapsed = self.variant == CommentVariant::Collapsed;
        let capped = self.variant == CommentVariant::DepthCapped || self.depth > 4;
        let depth = self.depth.min(4);
        let indent = (depth.saturating_sub(1) as f32) * if s.is_compact() { 12.0 } else { 18.0 };

        let author_color = if deleted {
            t.text_tertiary
        } else {
            t.text_primary
        };
        let author = text(self.author.clone())
            .font(s.ui(12.5, 600.0))
            .color(author_color)
            .truncate();
        let time = meta_text(s, self.time.clone());

        // --- collapsed header row -----------------------------------------
        if collapsed {
            let mut head = row()
                .w_full()
                .min_w(0.0)
                .gap(6.0)
                .items_center()
                .padding(4.0)
                .child(icon(icons::CHEVRON_RIGHT, 13.0).color(t.text_tertiary))
                .child(avatar(
                    s,
                    self.initials.clone(),
                    AvatarSize::Xs,
                    None,
                    false,
                ))
                .child(author)
                .child(time);
            let hidden = if self.hidden_replies > 0 {
                format!("{} replies hidden", self.hidden_replies)
            } else {
                "Show thread".to_string()
            };
            head = head.child(el().grow(1.0)).child(meta_text(s, hidden));
            let body = s.border(
                s.radius(head, Radius::Sm),
                if best {
                    BorderKind::Accent
                } else {
                    BorderKind::Subtle
                },
            );
            return indent_row(s, &body, indent, depth, best, true);
        }

        // --- header: avatar · author · time · best badge · compact votes ---
        let mut head = row()
            .w_full()
            .min_w(0.0)
            .gap(6.0)
            .items_center()
            .child(avatar(
                s,
                self.initials.clone(),
                AvatarSize::Xs,
                None,
                false,
            ))
            .child(author)
            .child(time);
        if best {
            head = head.child(meta_badge(s, "BEST ANSWER", Tone::Accent));
        }
        head = head.child(el().grow(1.0)).child(
            VoteRail::new(self.score)
                .state(self.vote)
                .compact(true)
                .horizontal(true)
                .build(s),
        );

        // --- body ----------------------------------------------------------
        let body_text = if deleted {
            text("Comment deleted by author.".to_string())
                .font(s.ui(12.5, 400.0))
                .color(t.text_tertiary)
                .wrap_anywhere()
        } else {
            text(self.body.clone())
                .font(s.ui(12.5, 400.0))
                .color(t.text_secondary)
                .wrap_anywhere()
        };
        let mut content = col()
            .w_full()
            .min_w(0.0)
            .gap(5.0)
            .child(head)
            .child(body_text);

        if capped {
            let more = row()
                .role("button")
                .gap(4.0)
                .items_center()
                .child(meta_text(s, "Continue thread".to_string()).color(t.accent_text))
                .child(icon(icons::CHEVRON_RIGHT, 12.0).color(t.accent_text));
            content = content.child(more);
        }

        // --- actions -------------------------------------------------------
        if !deleted {
            let mut actions = row()
                .w_full()
                .min_w(0.0)
                .gap(10.0)
                .items_center()
                .child(
                    row()
                        .role("button")
                        .gap(4.0)
                        .items_center()
                        .child(icon(icons::REPLY, 12.0).color(t.text_tertiary))
                        .child(
                            text("Reply".to_string())
                                .font(s.ui(11.0, 500.0))
                                .color(t.text_secondary),
                        ),
                )
                .child(
                    row()
                        .role("button")
                        .gap(4.0)
                        .items_center()
                        .child(icon(&TRASH, 12.0).color(t.text_tertiary))
                        .child(
                            text("Delete".to_string())
                                .font(s.ui(11.0, 500.0))
                                .color(t.text_tertiary),
                        ),
                );
            if best {
                actions = actions.child(
                    row()
                        .gap(4.0)
                        .items_center()
                        .child(icon(&CHECK_CIRCLE, 12.0).color(t.accent_text))
                        .child(
                            text("Resolved".to_string())
                                .font(s.ui(11.0, 550.0))
                                .color(t.accent_text),
                        ),
                );
            }
            content = content.child(actions);
        }

        let row_bg = if deleted {
            t.surface_1.mix(t.surface_0, 0.25)
        } else if best {
            t.accent_soft
                .mix(t.surface_1, if t.dark { 0.72 } else { 0.86 })
        } else {
            Color::TRANSPARENT
        };
        let mut content = content;
        if row_bg.a > 0.0 {
            content = content.padding(6.0).fill(row_bg).border(
                1.0,
                if deleted || best {
                    t.border_subtle
                } else {
                    Color::TRANSPARENT
                },
            );
            content = s.radius(content, Radius::Md);
        }
        indent_row(s, &content, indent, depth, best, deleted || best)
    }
}

/// Convenience builder for a comment variant with the common metadata filled in.
pub fn comment(
    s: &Style,
    variant: CommentVariant,
    author: impl Into<String>,
    initials: impl Into<String>,
    time: impl Into<String>,
    body: impl Into<String>,
) -> El {
    Comment::new(author, initials, time, body)
        .variant(variant)
        .build(s)
}

fn meta_badge(s: &Style, label: &str, tone: Tone) -> El {
    let p = s.tone(tone);
    let b = row()
        .h(18.0)
        .px(6.0)
        .center()
        .fill(p.bg)
        .border(1.0, p.border)
        .child(
            text(label.to_string())
                .font(s.mono(8.5, 600.0))
                .color(p.fg)
                .truncate(),
        );
    s.radius(b, Radius::Sm)
}

/// Wrap content with a depth indent and, below top level, a thread connector
/// line (accent when resolved/best, strong border otherwise). Depth is capped
/// at four visual levels.
fn indent_row(s: &Style, content: &El, indent: f32, depth: u8, best: bool, _muted: bool) -> El {
    let t = s.tokens();
    let mut outer = row()
        .w_full()
        .min_w(0.0)
        .items_stretch()
        .gap(6.0)
        .pl(indent);
    if depth >= 2 {
        outer = outer.child(el().w(2.0).h_full().radius(1.0).fill(if best {
            t.accent_border
        } else {
            t.border_strong
        }));
    }
    outer = outer.child(
        el().min_w(0.0)
            .grow(1.0)
            .items_start()
            .child(content.clone()),
    );
    outer
}
