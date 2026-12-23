//! 07a · forum, project & task composite specimens.

use chat_ui::kit::*;
use rune::{El, col, row};

pub(super) fn cells(s: &Style) -> (El, El, El, El) {

    // ---------------- 07 composites / rich primitives (C4) ----------------
    let comment_col = col()
        .w_full()
        .min_w(0.0)
        .gap(6.0)
        .child(
            Comment::new(
                "Sofia Almeida",
                "SA",
                "09:31",
                "Measured paint at 4.1 ms with 20k rooms; the budget leaves headroom.",
            )
            .depth(1)
            .score(42)
            .vote(VoteState::Up)
            .build(&s),
        )
        .child(
            Comment::new(
                "Theo Lindqvist",
                "TL",
                "09:34",
                "What about the unread badge pulse on low-end laptops?",
            )
            .variant(CommentVariant::Nested)
            .depth(2)
            .score(18)
            .build(&s),
        )
        .child(
            Comment::new(
                "Maya Chen",
                "MC",
                "09:38",
                "Cut the stagger to 0 ms on slow frames; the pulse costs under 2 ms.",
            )
            .variant(CommentVariant::Best)
            .depth(2)
            .score(27)
            .vote(VoteState::Up)
            .resolved(true)
            .build(&s),
        )
        .child(
            Comment::new(
                "Jonas Berg",
                "JB",
                "09:41",
                "Works for me — adding a perf test so the depth cap stays honest.",
            )
            .variant(CommentVariant::DepthCapped)
            .depth(5)
            .score(9)
            .build(&s),
        )
        .child(
            Comment::new("Priya Nair", "PN", "09:44", "")
                .variant(CommentVariant::Collapsed)
                .depth(2)
                .hidden_replies(12)
                .build(&s),
        )
        .child(
            Comment::new("[deleted]", "–", "08:40", "")
                .variant(CommentVariant::Deleted)
                .depth(2)
                .build(&s),
        );

    let vote_cell = row()
        .flex_wrap()
        .gap(10.0)
        .items_center()
        .child(VoteRail::new(42).build(&s))
        .child(VoteRail::new(128).state(VoteState::Up).build(&s))
        .child(VoteRail::new(3).state(VoteState::Down).build(&s))
        .child(
            col()
                .gap(8.0)
                .items_start()
                .child(VoteRail::new(42).compact(true).horizontal(true).build(&s))
                .child(
                    VoteRail::new(128)
                        .state(VoteState::Up)
                        .compact(true)
                        .build(&s),
                )
                .child(
                    VoteRail::new(3)
                        .state(VoteState::Down)
                        .compact(true)
                        .horizontal(true)
                        .build(&s),
                ),
        );

    let forum_col = col()
        .w_full()
        .min_w(0.0)
        .gap(10.0)
        .child(
            ForumPostCard::new(
                "Theo Lindqvist",
                "TL",
                "08:40",
                "Tag naming: lowercase, singular, max two words",
                "Keep tags predictable across channels: lowercase singular nouns, at most two words.",
            )
            .tag("Process", Tone::Neutral)
            .tag("Naming", Tone::Neutral)
            .score(128)
            .vote(VoteState::Up)
            .comments(9)
            .unread(true)
            .build(&s),
        )
        .child(
            ForumPostCard::new(
                "Sofia Almeida",
                "SA",
                "08:15",
                "Decision: compact workspace tokens ship as default",
                "Rail 52, sidebar 260, header 50 and panel 340 become the default density.",
            )
            .variant(ForumPostVariant::Pinned)
            .tag("Decision", Tone::Accent)
            .tag("Tokens", Tone::Neutral)
            .score(96)
            .vote(VoteState::Up)
            .comments(24)
            .build(&s),
        )
        .child(
            ForumPostCard::new(
                "Maya Chen",
                "MC",
                "07:52",
                "Checklist tap targets on mobile",
                "Raised rows to 36 px; resolved after review.",
            )
            .variant(ForumPostVariant::Resolved)
            .tag("Mobile", Tone::Neutral)
            .score(21)
            .comments(7)
            .build(&s),
        )
        .child(
            ForumPostCard::new(
                "Jonas Berg",
                "JB",
                "Yesterday",
                "Weekly design review moves to Thursday 10:00",
                "",
            )
            .compact(true)
            .score(21)
            .comments(7)
            .build(&s),
        )
        .child(
            ForumPostCard::new("Jonas Berg", "JB", "Mon", "", "")
                .deleted(true)
                .build(&s),
        );

    let task_col = col()
        .w_full()
        .min_w(0.0)
        .gap(10.0)
        .child(
            TaskCard::new("FC-42", "Wire message tokens into notebook bubbles")
                .priority(Priority::High)
                .label("Design", Tone::Accent)
                .label("Perf", Tone::Warning)
                .assignees(&["MC", "TL"], 1)
                .due("Fri")
                .meta("2/5")
                .build(&s),
        )
        .child(
            TaskCard::new("FC-43", "Thread panel polish")
                .variant(TaskCardVariant::Selected)
                .priority(Priority::Medium)
                .label("UI", Tone::Neutral)
                .assignees(&["SA"], 0)
                .due("Sep 24")
                .meta("4/4")
                .build(&s),
        )
        .child(
            TaskCard::new("FC-44", "Drag preview parity")
                .variant(TaskCardVariant::Dragging)
                .priority(Priority::Urgent)
                .label("Board", Tone::Danger)
                .assignees(&["MC", "TL", "SA"], 3)
                .due("Today")
                .overdue(true)
                .build(&s),
        )
        .child(
            TaskCard::new("FC-41", "Token audit pass")
                .variant(TaskCardVariant::Completed)
                .priority(Priority::Low)
                .label("Done", Tone::Success)
                .assignees(&["JB"], 0)
                .meta("5/5")
                .build(&s),
        );

    (comment_col, vote_cell, forum_col, task_col)
}
