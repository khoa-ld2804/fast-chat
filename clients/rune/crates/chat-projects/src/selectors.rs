//! Pure selectors, filters, sorting, due-date labels and URL query helpers.

use std::collections::{BTreeMap, HashMap, HashSet};

use chat_core::proto::{
    Label, Notification, Project, ProjectSection, SectionKind, Task, TaskPriority, TaskSort,
};

use crate::date::{add_days_iso, days_from_civil, local_today_iso, parse_iso_date};
use crate::ordering::section_kind;
use crate::rank::compare_rank;

mod filters;
mod grouping;
mod merge;
mod notifications;
mod query;

#[cfg(test)]
mod tests;

pub use filters::*;
pub use grouping::*;
pub use merge::*;
pub use notifications::*;
pub use query::*;
