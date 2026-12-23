//! Combined Forum + Documents surface for shell integration.
//!
//! Feature owners can embed [`forum::view`] or [`documents::view`] separately,
//! or host [`ForumDocsState`] with [`view`] to get a tabbed surface that keeps
//! both controllers' state together.

use chat_ui::primitives::{ButtonKind, button};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, col, row};

use crate::documents::state::DocumentState;
use crate::documents::tree::DocumentTree;
use crate::documents::view as documents_view;
use crate::documents::view::{DocumentHost, DocumentWorkspace};
use crate::forum::state::ForumState;
use crate::forum::view as forum_view;
use crate::forum::view::ForumHost;
use crate::i18n::t as i18n_t;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ForumDocsTab {
    Forum,
    Documents,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ForumDocsState {
    pub forum: ForumState,
    pub documents: DocumentWorkspace,
    pub tab: ForumDocsTab,
}

impl ForumDocsState {
    pub fn new(forum_room_id: impl Into<String>, document_room_id: impl Into<String>) -> Self {
        Self {
            forum: ForumState::new(forum_room_id),
            documents: DocumentWorkspace::new(document_room_id),
            tab: ForumDocsTab::Forum,
        }
    }

    pub fn select_tab(&mut self, tab: ForumDocsTab) {
        self.tab = tab;
    }

    pub fn reload_tree(&mut self, rooms: &[chat_proto::v1::Room]) {
        let mut tree = DocumentTree::from_rooms(rooms);
        tree.selected_id = self.documents.tree.selected_id.clone();
        self.documents.tree = tree;
    }
}

impl ForumHost for ForumDocsState {
    fn forum(&self) -> &ForumState {
        &self.forum
    }
    fn forum_mut(&mut self) -> &mut ForumState {
        &mut self.forum
    }
}

impl DocumentHost for ForumDocsState {
    fn document(&self) -> &DocumentState {
        &self.documents.document
    }
    fn document_mut(&mut self) -> &mut DocumentState {
        &mut self.documents.document
    }
    fn document_tree(&self) -> &DocumentTree {
        &self.documents.tree
    }
    fn document_tree_mut(&mut self) -> &mut DocumentTree {
        &mut self.documents.tree
    }
}

pub trait ForumDocsTabHost {
    fn forum_docs_tab(&self) -> ForumDocsTab;
    fn set_forum_docs_tab(&mut self, tab: ForumDocsTab);
}

impl ForumDocsTabHost for ForumDocsState {
    fn forum_docs_tab(&self) -> ForumDocsTab {
        self.tab
    }
    fn set_forum_docs_tab(&mut self, tab: ForumDocsTab) {
        self.select_tab(tab);
    }
}

/// Host-generic tabbed view so app shells can keep their own root state type.
pub fn view_host<S>(state: &S, t: &ChatTokens, compact: bool) -> El
where
    S: ForumHost + DocumentHost + ForumDocsTabHost + 'static,
{
    let tabs = row()
        .key("forum-docs-tabs")
        .w_full()
        .gap(scale::SPACE_2)
        .padding(scale::SPACE_2)
        .fill(t.surface_1)
        .child(
            button(
                t,
                i18n_t("forum.title"),
                if state.forum_docs_tab() == ForumDocsTab::Forum {
                    ButtonKind::Primary
                } else {
                    ButtonKind::Ghost
                },
            )
            .key("tab-forum")
            .on_press(|s: &mut S| s.set_forum_docs_tab(ForumDocsTab::Forum)),
        )
        .child(
            button(
                t,
                i18n_t("documents.title"),
                if state.forum_docs_tab() == ForumDocsTab::Documents {
                    ButtonKind::Primary
                } else {
                    ButtonKind::Ghost
                },
            )
            .key("tab-documents")
            .on_press(|s: &mut S| s.set_forum_docs_tab(ForumDocsTab::Documents)),
        );
    let body = match state.forum_docs_tab() {
        ForumDocsTab::Forum => forum_view::view::<S>(state, t, compact),
        ForumDocsTab::Documents => documents_view::view::<S>(state, t, compact),
    };
    col()
        .key("forum-docs-workspace")
        .w_full()
        .h_full()
        .fill(t.surface_0)
        .shape(t.paper_shape())
        .child(tabs)
        .child(col().w_full().grow(1.0).min_h(0.0).child(body))
}

/// Tabbed combined view (desktop + mobile via `compact`).
pub fn view(state: &ForumDocsState, t: &ChatTokens, compact: bool) -> El {
    view_host(state, t, compact)
}
