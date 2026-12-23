//! Rune views for Projects (home, My Tasks, board, list, timeline
//! placeholder, activity, task detail panel, create/edit dialogs, filters).
//!
//! Pure over `ProjectsState` + `ChatTokens`: no RPCs, no raw colors. The
//! `view` entrypoint is directly usable as a Rune root view for a
//! `ProjectsState` app; integration can also call `view_with(state, tokens,
//! compact)` from a larger shell.
//!
//! Responsive behavior:
//! - desktop (>= `COMPACT_BREAKPOINT`): multi-column board, split task detail
//!   panel on the right.
//! - mobile (< breakpoint): single-column board pager (Prev/Next column),
//!   task detail replaces the board/list body as a full-height sheet.

use std::rc::Rc;

use chat_core::proto::{
    Label, LabelTone, Project, ProjectMember, ProjectSection, SectionKind, Task, TaskComment,
    TaskDetail, TaskPriority,
};
use chat_ui::icons;
use chat_ui::kit::{
    self, Button, ButtonSize, ButtonVariant, Card, CardPadding, CardVariant, DialogSize, EmptySize,
    Priority, Radius, Style, Tone, Tooltip, TooltipSide, avatar, badge, count_badge, divider,
    empty_state, field, icon_button, label_chip, page_header, priority_badge, progress_bar,
    segment_item, segmented_track, settings_row, settings_section, status_badge,
};
use chat_ui::theme::{ChatTokens, scale};
use rune::{Cx, El, GrowthSpec, ScrollSpec, col, el, icon, row, text, text_input};

use crate::controller::{Overlay, ProjectViewKind, ProjectsAction, ProjectsRoute, ProjectsState};
use crate::date::timestamp_to_iso_date;
use crate::permissions::CallerPermissions;
use crate::rank::compare_rank;
use crate::selectors::{
    DueState, DueWindow, StatusFilter, TaskFilter, due_state, format_due_label, is_task_done,
    priority_order,
};

mod board;
mod board_controls;
mod chrome;
mod comments;
mod entry;
mod filters;
mod home;
mod list;
mod misc;
mod my_tasks;
mod overlay;
mod project;
mod style;
mod task_card;
mod task_detail;
mod timeline;

#[cfg(test)]
mod tests;

pub use comments::data_can_delete_comment;
pub use entry::{ProjectsHost, view, view_with};
pub use misc::{label_lookup, task_done, task_priority_rank};

pub(crate) use board::*;
pub(crate) use board_controls::*;
pub(crate) use chrome::*;
pub(crate) use comments::*;
pub(crate) use filters::*;
pub(crate) use home::*;
pub(crate) use list::*;
pub(crate) use misc::*;
pub(crate) use my_tasks::*;
pub(crate) use overlay::*;
pub(crate) use project::*;
pub(crate) use style::*;
pub(crate) use task_card::*;
pub(crate) use task_detail::*;
pub(crate) use timeline::*;
