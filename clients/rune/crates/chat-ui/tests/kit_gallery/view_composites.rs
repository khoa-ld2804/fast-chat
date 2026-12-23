//! 07 · composites & rich primitives section.

use rune::El;

use super::support::{GalleryState, cell, section};
use super::{view_composites_forum, view_composites_rich};

pub(super) fn build(state: &GalleryState) -> El {
    let s = state.style;
    let compact = s.is_compact();

    let (comment_col, vote_cell, forum_col, task_col) = view_composites_forum::cells(&s);
    let (docs_col, swatches_col, rich_col, tip_cell, grad_cell) =
        view_composites_rich::cells(&s);

    let parity_section = section(
        &s,
        "g-sec-parity",
        "07 · COMPOSITES & RICH PRIMITIVES",
        "Forum, projects, docs, appearance & content",
        vec![
            cell(
                &s,
                "g-cell-comment",
                Some(if compact { 0.0 } else { 430.0 }),
                comment_col,
            ),
            cell(
                &s,
                "g-cell-vote-rail",
                Some(if compact { 0.0 } else { 260.0 }),
                vote_cell,
            ),
            cell(
                &s,
                "g-cell-forum-post",
                Some(if compact { 0.0 } else { 450.0 }),
                forum_col,
            ),
            cell(
                &s,
                "g-cell-task-card",
                Some(if compact { 0.0 } else { 290.0 }),
                task_col,
            ),
            cell(
                &s,
                "g-cell-doc-tree",
                Some(if compact { 0.0 } else { 270.0 }),
                docs_col,
            ),
            cell(
                &s,
                "g-cell-theme-swatches",
                Some(if compact { 0.0 } else { 260.0 }),
                swatches_col,
            ),
            cell(
                &s,
                "g-cell-rich-content",
                Some(if compact { 0.0 } else { 450.0 }),
                rich_col,
            ),
            cell(
                &s,
                "g-cell-tooltip",
                Some(if compact { 0.0 } else { 380.0 }),
                tip_cell,
            ),
            cell(
                &s,
                "g-cell-gradient-mark",
                Some(if compact { 0.0 } else { 280.0 }),
                grad_cell,
            ),
        ],
    );


    parity_section
}
