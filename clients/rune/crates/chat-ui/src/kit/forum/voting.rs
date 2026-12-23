use rune::{Color, El, col, el, icon, row, text};

use super::super::style::{BorderKind, Radius, Style};
use crate::icons;

/* --------------------------------- voting --------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum VoteState {
    Neutral,
    Up,
    Down,
}

impl VoteState {
    pub const ALL: [VoteState; 3] = [VoteState::Neutral, VoteState::Up, VoteState::Down];

    pub const fn id(self) -> &'static str {
        match self {
            VoteState::Neutral => "neutral",
            VoteState::Up => "upvoted",
            VoteState::Down => "downvoted",
        }
    }
}

/// Forum post/comment voting rail (vertical arrow · score · arrow) with a
/// compact horizontal score pill for inline comment/header use.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct VoteRail {
    score: i32,
    state: VoteState,
    compact: bool,
    horizontal: bool,
}

impl VoteRail {
    pub fn new(score: i32) -> Self {
        Self {
            score,
            state: VoteState::Neutral,
            compact: false,
            horizontal: false,
        }
    }

    pub fn state(mut self, state: VoteState) -> Self {
        self.state = state;
        self
    }

    pub fn compact(mut self, compact: bool) -> Self {
        self.compact = compact;
        self
    }

    /// Lay the arrows out horizontally (footer vote control / compact pill).
    pub fn horizontal(mut self, horizontal: bool) -> Self {
        self.horizontal = horizontal;
        self
    }

    pub fn build(self, s: &Style) -> El {
        let t = s.tokens();
        let compact = self.compact;
        let button = |glyph: &'static rune::Icon, active: bool, tone: Color, fill: Color| -> El {
            let size = if compact { 24.0 } else { 30.0 };
            let mut b = el()
                .role("button")
                .size(size, size)
                .radius(size / 2.0)
                .center()
                .fill(if active { fill } else { Color::TRANSPARENT })
                .hover(if active { fill } else { t.surface_2 })
                .child(
                    icon(glyph, if compact { 13.0 } else { 15.0 }).color(if active {
                        tone
                    } else {
                        t.text_tertiary
                    }),
                );
            if active {
                b = b.border(1.0, tone.mix(t.surface_1, 0.45));
            }
            b
        };
        let up = button(
            icons::ARROW_UP,
            self.state == VoteState::Up,
            t.accent_text,
            t.accent_soft,
        );
        let down = button(
            icons::ARROW_DOWN,
            self.state == VoteState::Down,
            t.danger,
            t.danger_soft,
        );
        let score_color = match self.state {
            VoteState::Up => t.accent_text,
            VoteState::Down => t.danger,
            VoteState::Neutral => t.text_primary,
        };
        let score = text(self.score.to_string())
            .font(s.mono(if compact { 10.5 } else { 12.5 }, 600.0))
            .color(score_color);

        let (rail, radius) = if self.horizontal || compact {
            let h = if compact { 24.0 } else { 30.0 };
            let r = row()
                .h(h)
                .px(if compact { 2.0 } else { 4.0 })
                .gap(if compact { 1.0 } else { 3.0 })
                .items_center()
                .fill(t.surface_inset)
                .border(1.0, t.border_subtle)
                .child(up)
                .child(el().min_w(20.0).center().child(score))
                .child(down);
            (r, Radius::Sm)
        } else {
            let r = col()
                .w(46.0)
                .py(6.0)
                .px(4.0)
                .gap(2.0)
                .items_center()
                .fill(t.surface_1)
                .child(up)
                .child(el().min_h(20.0).center().child(score))
                .child(down);
            (r, Radius::Feature)
        };
        let rail = s.radius(rail, radius);
        let rail = if compact {
            rail
        } else {
            s.border(rail, BorderKind::Subtle)
        };
        rail
    }
}

/// Convenience constructor for a neutral vertical vote rail.
pub fn vote_rail(s: &Style, score: i32, state: VoteState) -> El {
    VoteRail::new(score).state(state).build(s)
}
