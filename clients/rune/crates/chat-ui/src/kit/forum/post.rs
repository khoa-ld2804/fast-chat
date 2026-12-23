use rune::{El, col, el, icon, row, text};

use super::super::data::{AvatarSize, avatar, label_chip, meta_text};
use super::super::style::{BorderKind, Radius, Style, Tone};
use super::comments::{CHECK_CIRCLE, TRASH};
use super::voting::{VoteRail, VoteState};
use crate::icons;

/* ------------------------------ forum post card --------------------------- */

static COMMENT_ICON: rune::Icon = rune::Icon {
    name: "kit-comment-bubble",
    view: 24.0,
    body: r#"<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M21 12a8 8 0 0 1-8 8H7l-4 3V12a8 8 0 0 1 8-8h2a8 8 0 0 1 8 8Z"/>"#,
};

static SHARE: rune::Icon = rune::Icon {
    name: "kit-share",
    view: 24.0,
    body: r#"<circle fill="none" stroke="currentColor" stroke-width="2" cx="18" cy="5" r="2.5"/><circle fill="none" stroke="currentColor" stroke-width="2" cx="6" cy="12" r="2.5"/><circle fill="none" stroke="currentColor" stroke-width="2" cx="18" cy="19" r="2.5"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="m8.2 10.8 7.6-4.3"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="m8.2 13.2 7.6 4.3"/>"#,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ForumPostVariant {
    Open,
    Resolved,
    Pinned,
}

impl ForumPostVariant {
    pub const ALL: [ForumPostVariant; 3] = [
        ForumPostVariant::Open,
        ForumPostVariant::Resolved,
        ForumPostVariant::Pinned,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            ForumPostVariant::Open => "open",
            ForumPostVariant::Resolved => "resolved",
            ForumPostVariant::Pinned => "pinned",
        }
    }
}

/// Compact Reddit-style forum post card: author avatar/meta, title, rendered
/// body, tag chips, vote rail + comment/share footer, pinned/resolved/unread
/// states and tombstone/compact presentations.
#[derive(Debug, Clone)]
pub struct ForumPostCard {
    author: String,
    initials: String,
    time: String,
    title: String,
    body: String,
    variant: ForumPostVariant,
    tags: Vec<(String, Tone)>,
    score: i32,
    vote: VoteState,
    comments: u32,
    unread: bool,
    deleted: bool,
    compact: bool,
}

impl ForumPostCard {
    pub fn new(
        author: impl Into<String>,
        initials: impl Into<String>,
        time: impl Into<String>,
        title: impl Into<String>,
        body: impl Into<String>,
    ) -> Self {
        Self {
            author: author.into(),
            initials: initials.into(),
            time: time.into(),
            title: title.into(),
            body: body.into(),
            variant: ForumPostVariant::Open,
            tags: Vec::new(),
            score: 0,
            vote: VoteState::Neutral,
            comments: 0,
            unread: false,
            deleted: false,
            compact: false,
        }
    }

    pub fn variant(mut self, variant: ForumPostVariant) -> Self {
        self.variant = variant;
        self
    }

    pub fn tag(mut self, label: impl Into<String>, tone: Tone) -> Self {
        self.tags.push((label.into(), tone));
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

    pub fn comments(mut self, comments: u32) -> Self {
        self.comments = comments;
        self
    }

    pub fn unread(mut self, unread: bool) -> Self {
        self.unread = unread;
        self
    }

    pub fn deleted(mut self, deleted: bool) -> Self {
        self.deleted = deleted;
        self
    }

    /// Compact one-line feed variant (mobile / dense lists).
    pub fn compact(mut self, compact: bool) -> Self {
        self.compact = compact;
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let pinned = self.variant == ForumPostVariant::Pinned;
        let resolved = self.variant == ForumPostVariant::Resolved;

        if self.compact {
            let mut body = row()
                .w_full()
                .min_w(0.0)
                .gap(8.0)
                .items_center()
                .child(
                    VoteRail::new(self.score)
                        .state(self.vote)
                        .compact(true)
                        .build(s),
                )
                .child(
                    col()
                        .grow(1.0)
                        .min_w(0.0)
                        .gap(2.0)
                        .child(
                            text(self.title.clone())
                                .font(s.ui(13.0, 600.0))
                                .color(if self.deleted {
                                    t.text_tertiary
                                } else {
                                    t.text_primary
                                })
                                .truncate(),
                        )
                        .child(
                            row()
                                .gap(5.0)
                                .items_center()
                                .child(meta_text(s, self.author.clone()))
                                .child(meta_text(s, "·"))
                                .child(meta_text(s, self.time.clone())),
                        ),
                )
                .child(vote_count_meta(s, &COMMENT_ICON, self.comments));
            if self.deleted {
                body = row()
                    .w_full()
                    .min_w(0.0)
                    .gap(8.0)
                    .items_center()
                    .child(
                        el().size(24.0, 24.0)
                            .center()
                            .radius(12.0)
                            .border(1.0, t.border_subtle)
                            .child(icon(&TRASH, 12.0).color(t.text_tertiary)),
                    )
                    .child(
                        text("[deleted]".to_string())
                            .font(s.ui(12.0, 600.0))
                            .color(t.text_tertiary),
                    )
                    .child(el().grow(1.0))
                    .child(meta_text(s, self.time.clone()));
            }
            let c = body.padding(10.0).fill(t.surface_1);
            let c = s.radius(c, Radius::Md);
            let c = s.border(
                c,
                if self.unread {
                    BorderKind::Accent
                } else {
                    BorderKind::Subtle
                },
            );
            return c;
        }

        // --- standard card body -------------------------------------------
        let mut content = col().w_full().min_w(0.0).gap(7.0);
        if self.deleted {
            let mut head = row()
                .w_full()
                .min_w(0.0)
                .gap(8.0)
                .items_center()
                .child(
                    el().size(26.0, 26.0)
                        .center()
                        .radius(13.0)
                        .border(1.0, t.border_subtle)
                        .child(icon(&TRASH, 12.0).color(t.text_tertiary)),
                )
                .child(
                    text("[deleted]".to_string())
                        .font(s.ui(12.0, 600.0))
                        .color(t.text_tertiary),
                )
                .child(meta_text(s, self.time.clone()));
            if self.unread {
                head = head.child(el().size(7.0, 7.0).radius(3.5).fill(t.accent));
            }
            content = content.child(head).child(
                text("This post was removed by its author.".to_string())
                    .font(s.ui(12.0, 400.0))
                    .color(t.text_tertiary)
                    .wrap_anywhere(),
            );
        } else {
            let mut head = row()
                .w_full()
                .min_w(0.0)
                .gap(6.0)
                .items_center()
                .child(avatar(
                    s,
                    self.initials.clone(),
                    AvatarSize::Sm,
                    None,
                    false,
                ))
                .child(
                    text(self.author.clone())
                        .font(s.ui(12.0, 600.0))
                        .color(t.text_primary)
                        .truncate(),
                )
                .child(meta_text(s, "·"))
                .child(meta_text(s, self.time.clone()));
            if pinned {
                let badge = row()
                    .gap(3.0)
                    .items_center()
                    .h(20.0)
                    .px(7.0)
                    .fill(t.accent_soft)
                    .border(1.0, t.accent_border)
                    .child(icon(icons::PIN, 10.0).color(t.accent_text))
                    .child(
                        text("Pinned".to_string())
                            .font(s.ui(10.0, 600.0))
                            .color(t.accent_text),
                    );
                head = head.child(s.radius(badge, Radius::Sm));
            } else if resolved {
                let p = s.tone(Tone::Success);
                let badge = row()
                    .gap(3.0)
                    .items_center()
                    .h(20.0)
                    .px(7.0)
                    .fill(p.bg)
                    .border(1.0, p.border)
                    .child(icon(&CHECK_CIRCLE, 11.0).color(p.fg))
                    .child(
                        text("Resolved".to_string())
                            .font(s.ui(10.0, 600.0))
                            .color(p.fg),
                    );
                head = head.child(s.radius(badge, Radius::Sm));
            }
            if self.unread {
                head = head.child(el().size(7.0, 7.0).radius(3.5).fill(t.accent));
            }
            content = content.child(head);
            content = content.child(
                text(self.title.clone())
                    .font(s.display(18.0, 700.0))
                    .color(t.text_primary)
                    .wrap_anywhere(),
            );
            content = content.child(
                text(self.body.clone())
                    .font(s.ui(12.5, 400.0))
                    .color(t.text_secondary)
                    .wrap_anywhere(),
            );
        }

        if !self.tags.is_empty() {
            let mut tags = row().flex_wrap().gap(5.0).items_center();
            for (label, tone) in &self.tags {
                tags = tags.child(label_chip(s, label.clone(), *tone, false));
            }
            content = content.child(tags);
        }

        if self.deleted {
            let card = content
                .padding(if s.is_compact() { 10.0 } else { 12.0 })
                .fill(t.surface_1);
            let card = s.radius(card, Radius::Lg);
            let card = s.border(
                card,
                if self.unread {
                    BorderKind::Accent
                } else {
                    BorderKind::Subtle
                },
            );
            return card;
        }

        // --- footer: vote rail + comments + share --------------------------
        let footer = row()
            .w_full()
            .min_w(0.0)
            .gap(8.0)
            .items_center()
            .child(
                VoteRail::new(self.score)
                    .state(self.vote)
                    .compact(true)
                    .horizontal(true)
                    .build(s),
            )
            .child(
                row()
                    .role("button")
                    .h(24.0)
                    .px(6.0)
                    .gap(4.0)
                    .items_center()
                    .radius(12.0)
                    .hover(t.surface_2)
                    .child(icon(&COMMENT_ICON, 13.0).color(t.text_secondary))
                    .child(
                        text(format!(
                            "{} {}",
                            self.comments,
                            if self.comments == 1 {
                                "comment"
                            } else {
                                "comments"
                            }
                        ))
                        .font(s.ui(11.0, 500.0))
                        .color(t.text_secondary),
                    ),
            )
            .child(
                row()
                    .role("button")
                    .h(24.0)
                    .px(6.0)
                    .gap(4.0)
                    .items_center()
                    .radius(12.0)
                    .hover(t.surface_2)
                    .child(icon(&SHARE, 13.0).color(t.text_secondary))
                    .child(
                        text("Share".to_string())
                            .font(s.ui(11.0, 500.0))
                            .color(t.text_secondary),
                    ),
            );
        content = content.child(footer);

        let mut card = content
            .padding(if s.is_compact() { 10.0 } else { 12.0 })
            .fill(t.surface_1);
        if pinned {
            card = card.fill(
                t.accent_soft
                    .mix(t.surface_1, if t.dark { 0.86 } else { 0.92 }),
            );
        }
        let card = s.radius(card, Radius::Lg);
        let card = s.border(
            card,
            if self.unread || pinned || resolved {
                BorderKind::Accent
            } else {
                BorderKind::Subtle
            },
        );
        s.lift(card, 1.0)
    }
}

fn vote_count_meta(s: &Style, glyph: &'static rune::Icon, count: u32) -> El {
    let t = s.tokens();
    row()
        .gap(3.0)
        .items_center()
        .child(icon(glyph, 12.0).color(t.text_tertiary))
        .child(
            text(count.to_string())
                .font(s.mono(10.0, 500.0))
                .color(t.text_tertiary),
        )
}
