//! Documents top-level layout, sidebar tree and shared view helpers.

use chat_ui::icons;
use chat_ui::kit::{
    self, ButtonSize, ButtonVariant, DocTreeRow, DocTreeVariant,
    Style,
};
use chat_ui::primitives::caption;
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, GrowthSpec, ScrollSpec, col, el, row};

use crate::documents::tree::DocumentNodeKind;
use crate::editor::MarkdownFormatAction;
use crate::i18n::{t as i18n_t, tr as i18n_tr};

use super::host::DocumentHost;
use super::pane::document_pane;

/// Main documents view. `compact` switches desktop 724 doc column + 328
/// outline panel → single-pane mobile tree/list ↔ editor with back nav.
pub fn view<S: DocumentHost + 'static>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let has_selection = state.document_tree().selected_id.is_some();
    let body = if compact {
        if has_selection {
            col()
                .key("documents-stacked")
                .w_full()
                .h_full()
                .gap(0.0)
                .child(document_pane::<S>(state, t, true))
        } else {
            col()
                .key("documents-stacked")
                .w_full()
                .h_full()
                .gap(0.0)
                .child(sidebar_view::<S>(state, t, true))
        }
    } else {
        // 724 px document column centered in the main area + 328 px outline.
        let main = row()
            .w_full()
            .h_full()
            .grow(1.0)
            .min_w(0.0)
            .justify_center()
            .child(document_pane::<S>(state, t, false));
        row()
            .key("documents-split")
            .w_full()
            .h_full()
            .child(main)
            .child(el().w(1.0).h_full().fill(t.border_subtle))
            .child(sidebar_view::<S>(state, t, false))
    };
    col().key("documents-view").w_full().h_full().child(body)
}

fn sidebar_view<S: DocumentHost + 'static>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let tree = state.document_tree();
    let row_count = tree.sidebar_row_count();
    let list = if row_count == 0 {
        col()
            .w_full()
            .gap(2.0)
            .key("document-tree")
            .child(caption(t, &i18n_t("documents.noDocuments")))
    } else {
        let tokens = *t;
        col()
            .w_full()
            .gap(2.0)
            .key("document-tree")
            .growth(GrowthSpec::default())
            .virtual_keep_mounted_up_to(24)
            .virtual_rows_key_with(
                row_count,
                34.0,
                move |s: &S, index, emit| match s.document_tree().sidebar_row_at(index) {
                    Some(row) => stack_key("doc-tree-node-", &row.id, emit),
                    None => stack_index_key("doc-tree-missing-", index, emit),
                },
                move |s: &S, index| {
                    let tree = s.document_tree();
                    let Some(row_model) = tree.sidebar_row_at(index) else {
                        return col().key("doc-tree-missing").w_full();
                    };
                    let active = tree.selected_id.as_deref() == Some(row_model.id.as_str());
                    let id = row_model.id.clone();
                    let depth = row_model.depth.min(4) as u8;
                    let style = Style::from_tokens(&tokens).compact(compact);
                    match row_model.kind {
                        DocumentNodeKind::Folder => {
                            let has_children = row_model.has_children;
                            let glyph = if row_model.collapsed {
                                icons::CHEVRON_RIGHT
                            } else {
                                icons::CHEVRON_DOWN
                            };
                            let toggle_id = id.clone();
                            let variant = if depth > 0 {
                                DocTreeVariant::Nested
                            } else {
                                DocTreeVariant::Inactive
                            };
                            DocTreeRow::new(row_model.title.clone())
                                .variant(variant)
                                .depth(depth)
                                .glyph(glyph)
                                .build(&style)
                                .key(format!("doc-tree-node-{}", row_model.id))
                                .role("button")
                                .label(i18n_tr(
                                    "documents.folderToggle",
                                    &[
                                        (
                                            "action",
                                            &if row_model.collapsed {
                                                i18n_t("documents.expandFolder")
                                            } else {
                                                i18n_t("documents.collapseFolder")
                                            },
                                        ),
                                        ("title", row_model.title.as_str()),
                                    ],
                                ))
                                .on_press(move |s: &mut S| {
                                    if has_children {
                                        s.document_tree_mut().toggle_collapsed(&toggle_id);
                                    }
                                })
                        }
                        DocumentNodeKind::Document => {
                            let variant = if active {
                                DocTreeVariant::Active
                            } else if depth > 0 {
                                DocTreeVariant::Nested
                            } else {
                                DocTreeVariant::Inactive
                            };
                            let mut tree_row = DocTreeRow::new(row_model.title.clone())
                                .variant(variant)
                                .depth(depth);
                            if active {
                                tree_row = tree_row.badge("open");
                            }
                            tree_row
                                .build(&style)
                                .key(format!("doc-tree-node-{}", row_model.id))
                                .on_press(move |s: &mut S| {
                                    s.document_tree_mut().select(id.clone());
                                })
                        }
                    }
                },
            )
    };

    let s = Style::from_tokens(t).compact(compact);
    let mut sidebar = col()
        .key("documents-sidebar")
        .min_h(0.0)
        .gap(scale::SPACE_2)
        .padding(if compact {
            scale::SPACE_3
        } else {
            scale::SPACE_4
        })
        .fill(t.surface_1);
    if compact {
        sidebar = sidebar.w_full().grow(1.0);
    } else {
        sidebar = sidebar.w(328.0).min_w(328.0).max_w(328.0).h_full();
    }
    sidebar
        .child(
            col()
                .w_full()
                .grow(1.0)
                .min_h(0.0)
                .gap(scale::SPACE_2)
                .scroll(ScrollSpec {
                    stick_bottom: false,
                })
                .child(
                    row()
                        .key("documents-sidebar-header")
                        .w_full()
                        .h(28.0)
                        .items_center()
                        .child(kit::card_header(
                            &s,
                            if compact {
                                i18n_t("documents.title")
                            } else {
                                i18n_t("documents.outline")
                            },
                            None,
                            Some(
                                kit::Button::new(&i18n_t("documents.newFolder"))
                                    .variant(ButtonVariant::Secondary)
                                    .size(ButtonSize::Sm)
                                    .build(&s)
                                    .key("doc-new-folder")
                                    .on_press(|s: &mut S| {
                                        let tree = s.document_tree_mut();
                                        let next =
                                            tree.nodes().filter(|node| node.is_folder()).count()
                                                + 1;
                                        let _ = tree.create_folder(i18n_tr(
                                            "documents.folderDefault",
                                            &[("number", &next.to_string())],
                                        ));
                                    }),
                            ),
                        )),
                )
                .child(list),
        )
        .child(
            caption(t, &i18n_t("documents.folderDraftNote"))
                .w_full()
                .wrap(),
        )
}

pub(super) fn stack_key(prefix: &str, id: &str, emit: &mut dyn FnMut(&str)) {
    const CAP: usize = 192;
    let n = prefix.len() + id.len();
    if n <= CAP {
        let mut buf = [0u8; CAP];
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        buf[prefix.len()..n].copy_from_slice(id.as_bytes());
        if let Ok(key) = std::str::from_utf8(&buf[..n]) {
            emit(key);
            return;
        }
    }
    emit(&format!("{prefix}{id}"));
}

pub(super) fn stack_index_key(prefix: &str, index: usize, emit: &mut dyn FnMut(&str)) {
    let mut digits = [0u8; 20];
    let mut n = 0;
    let mut value = index;
    loop {
        digits[n] = b'0' + (value % 10) as u8;
        n += 1;
        value /= 10;
        if value == 0 {
            break;
        }
    }
    let total = prefix.len() + n;
    let mut buf = [0u8; 64];
    if total <= buf.len() {
        buf[..prefix.len()].copy_from_slice(prefix.as_bytes());
        for i in 0..n {
            buf[prefix.len() + i] = digits[n - 1 - i];
        }
        if let Ok(key) = std::str::from_utf8(&buf[..total]) {
            emit(key);
        }
    }
}

pub(super) fn action_label_i18n(action: MarkdownFormatAction) -> String {
    let key = match action {
        MarkdownFormatAction::Bold => "markdown.bold",
        MarkdownFormatAction::Italic => "markdown.italic",
        MarkdownFormatAction::InlineCode => "markdown.code",
        MarkdownFormatAction::Link => "markdown.link",
        MarkdownFormatAction::Quote => "markdown.quote",
        MarkdownFormatAction::CodeBlock => "markdown.codeBlock",
        MarkdownFormatAction::BulletList => "markdown.bulletList",
        MarkdownFormatAction::NumberedList => "markdown.orderedList",
    };
    i18n_t(key)
}
