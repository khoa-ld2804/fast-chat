//! Documents workspace pane: read, edit and preview modes.

use chat_ui::icons;
use chat_ui::kit::{
    self, IconButton, IconButtonVariant, Style, Tone, Tooltip, TooltipSide,
};
use chat_ui::primitives::{ButtonKind, button, caption, danger_button, empty_state};
use chat_ui::theme::{ChatTokens, scale};
use rune::{El, ScrollSpec, Tx, col, el, icon, row, text, text_input};

use crate::documents::selectors::{
    document_error_text, document_status_message, select_document_view,
};
use crate::documents::state::{DocumentAction, DocumentMode, DocumentSaveStatus};
use crate::editor::{MarkdownFormatAction, apply_markdown_format};
use crate::i18n::{t as i18n_t, tr as i18n_tr};
use crate::links::{confirm_link, dismiss_link, handle_link};
use crate::markdown::LinkSafety;

use super::content::rich_markdown;
use super::host::DocumentHost;
use super::render::action_label_i18n;

pub(super) fn document_pane<S: DocumentHost + 'static>(state: &S, t: &ChatTokens, compact: bool) -> El {
    let doc = state.document();
    let s = Style::from_tokens(t).compact(compact);
    let mut pane = col()
        .key("document-pane")
        .min_h(0.0)
        .gap(scale::SPACE_3)
        .padding(if compact { scale::SPACE_4 } else { 24.0 })
        .scroll(ScrollSpec {
            stick_bottom: false,
        });
    if compact {
        pane = pane.w_full().grow(1.0).h_full();
    } else {
        // Penpot: exact 724 px document column (no grow; centered by row).
        pane = pane.w(724.0).min_w(724.0).max_w(724.0).h_full();
    }

    if doc.loading {
        return pane.child(
            col()
                .key("document-loading")
                .w_full()
                .gap(scale::SPACE_2)
                .role("status")
                .label(&i18n_t("documents.loadingLabel"))
                .child(kit::skeleton_row(&s))
                .child(kit::skeleton(&s, 360.0, 14.0))
                .child(kit::skeleton_row(&s))
                .child(kit::skeleton(&s, 220.0, 10.0)),
        );
    }

    let view = select_document_view(doc);
    // Compact 50px document header: back (mobile) + icon tile + display title
    // + DOC badge. The title key moves into the header for read/preview.
    let header_title = match view.mode {
        DocumentMode::Read => view.display_title.clone(),
        DocumentMode::Preview => view.draft_display_title.clone(),
        DocumentMode::Edit => i18n_t("documents.editDocument"),
    };
    let mut header = row()
        .key("document-header")
        .w_full()
        .h(scale::HEADER_HEIGHT)
        .gap(10.0)
        .items_center();
    if compact {
        let back = IconButton::new(icons::REPLY, i18n_t("documents.backToDocuments"))
            .size(36.0)
            .variant(IconButtonVariant::Ghost)
            .build(&s)
            .key("document-back");
        header = header.child(
            Tooltip::label(i18n_t("documents.backToDocuments"))
                .side(TooltipSide::Bottom)
                .attach(back)
                .on_press(|s: &mut S| {
                    s.document_tree_mut().selected_id = None;
                }),
        );
    }
    let tile = el()
        .size(28.0, 28.0)
        .center()
        .fill(t.accent_soft)
        .child(icon(icons::FILE_TEXT, 15.0).color(t.accent_text));
    let tile = s.radius(tile, kit::Radius::Lg);
    let title_el = text(header_title)
        .font(s.display(if compact { 18.0 } else { 19.0 }, 700.0))
        .color(t.text_primary)
        .truncate();
    let title_el = if view.mode == DocumentMode::Edit {
        title_el
    } else {
        title_el.key("document-title")
    };
    pane = pane.child(
        header
            .child(s.border(tile, kit::BorderKind::Accent))
            .child(title_el)
            .child(kit::badge(&s, "DOC", Tone::Accent)),
    );

    if let Some(error) = &doc.error {
        let conflict = view.conflict || error.reason == "conflict";
        let notice = kit::toast(
            &s,
            if conflict {
                Tone::Warning
            } else {
                Tone::Danger
            },
            document_error_text(doc),
            Some(error.reason.as_str()),
            false,
        )
        .key("document-error")
        .on_press(|s: &mut S| {
            s.document_mut().dispatch(DocumentAction::DismissError);
        });
        let mut banner = col().w_full().gap(scale::SPACE_2).child(notice);
        if conflict {
            banner = banner.child(
                row().w_full().justify_end().child(
                    button(t, i18n_t("documents.reload"), ButtonKind::Primary)
                        .key("document-reload-latest")
                        .on_press(|s: &mut S| {
                            s.document_mut().dispatch(DocumentAction::ReloadLatest);
                        }),
                ),
            );
        }
        pane = pane.child(banner);
    }

    if view.mode == DocumentMode::Edit {
        let title_field = text_input(&doc.title_edit, s.display(19.0, 680.0))
            .key("document-title-input")
            .label(&i18n_t("documents.titleLabel"))
            .placeholder(&i18n_t("documents.titlePlaceholder"), t.text_tertiary)
            .color(t.text_primary)
            .w_full()
            .min_h(40.0)
            .padding(scale::SPACE_2)
            .radius(scale::RADIUS_MD)
            .fill(t.surface_inset)
            .border(1.0, t.border_subtle)
            .on_edit(|s: &mut S| s.document_mut().title_edit_input());
        pane = pane.child(title_field);
    }

    // Mode action bar: Edit / Preview / Save / Cancel.
    let mut controls = row()
        .key("document-mode-bar")
        .w_full()
        .gap(scale::SPACE_2)
        .items_center();
    match view.mode {
        DocumentMode::Read => {
            if view.can_edit {
                controls = controls
                    .child(
                        button(t, i18n_t("documents.edit"), ButtonKind::Primary)
                            .key("document-enter-edit")
                            .on_press(|s: &mut S| {
                                s.document_mut()
                                    .dispatch(DocumentAction::SetMode(DocumentMode::Edit));
                            }),
                    )
                    .child(
                        button(t, i18n_t("documents.preview"), ButtonKind::Secondary)
                            .key("document-read-preview")
                            .on_press(|s: &mut S| {
                                s.document_mut()
                                    .dispatch(DocumentAction::SetMode(DocumentMode::Preview));
                            }),
                    );
            }
        }
        DocumentMode::Edit => {
            controls = controls
                .child(
                    button(t, i18n_t("documents.preview"), ButtonKind::Secondary)
                        .key("document-preview-toggle")
                        .on_press(|s: &mut S| {
                            s.document_mut()
                                .dispatch(DocumentAction::SetMode(DocumentMode::Preview));
                        }),
                )
                .child(
                    button(
                        t,
                        if view.pending {
                            i18n_t("common.saving")
                        } else {
                            i18n_t("common.save")
                        },
                        ButtonKind::Primary,
                    )
                    .key("document-save")
                    .on_press(|s: &mut S| {
                        s.document_mut().dispatch(DocumentAction::Save);
                    }),
                )
                .child(
                    button(t, i18n_t("common.cancel"), ButtonKind::Ghost)
                        .key("document-cancel")
                        .on_press(|s: &mut S| {
                            s.document_mut().dispatch(DocumentAction::Cancel);
                        }),
                );
        }
        DocumentMode::Preview => {
            if view.can_edit {
                controls = controls.child(
                    button(t, i18n_t("documents.backToEdit"), ButtonKind::Primary)
                        .key("document-back-edit")
                        .on_press(|s: &mut S| {
                            s.document_mut()
                                .dispatch(DocumentAction::SetMode(DocumentMode::Edit));
                        }),
                );
            }
            controls = controls.child(
                button(t, i18n_t("documents.readMode"), ButtonKind::Ghost)
                    .key("document-back-read")
                    .on_press(|s: &mut S| {
                        s.document_mut()
                            .dispatch(DocumentAction::SetMode(DocumentMode::Read));
                    }),
            );
        }
    }
    pane = pane.child(controls);

    // Status/meta line.
    let meta_text = if !view.updated_label.is_empty() {
        let revision = i18n_tr(
            "documents.revision",
            &[("revision", &view.revision.to_string())],
        );
        format!(
            "{} · {} · {}",
            view.status_message, revision, view.updated_label
        )
    } else {
        let revision = i18n_tr(
            "documents.revision",
            &[("revision", &view.revision.to_string())],
        );
        format!("{} · {}", view.status_message, revision)
    };
    pane = pane.child(
        row()
            .w_full()
            .key("document-status")
            .role("status")
            .label(meta_text.clone())
            .child(text(meta_text).font(t.label()).color(if view.conflict {
                t.warning
            } else {
                t.text_tertiary
            })),
    );

    if let Some(link) = &doc.pending_link {
        pane = pane.child(
            col()
                .key("document-link-confirm")
                .w_full()
                .role("alert")
                .label(i18n_tr("forum.insecureOpenLabel", &[("url", &link.url)]))
                .gap(scale::SPACE_2)
                .child(kit::toast(
                    &s,
                    Tone::Warning,
                    i18n_tr("documents.linkWarning", &[("url", &link.url)]),
                    None,
                    false,
                ))
                .child(
                    row()
                        .w_full()
                        .justify_end()
                        .gap(scale::SPACE_2)
                        .child(
                            button(t, i18n_t("forum.openAnyway"), ButtonKind::Secondary)
                                .key("document-link-open")
                                .on_press(|s: &mut S, tx: &mut Tx| {
                                    confirm_link(&mut s.document_mut().pending_link, tx);
                                }),
                        )
                        .child(
                            button(t, i18n_t("common.cancel"), ButtonKind::Ghost)
                                .key("document-link-cancel")
                                .on_press(|s: &mut S| {
                                    dismiss_link(&mut s.document_mut().pending_link);
                                }),
                        ),
                ),
        );
    }
    if doc.confirm_cancel {
        pane = pane.child(
            col()
                .key("document-cancel-confirm")
                .w_full()
                .role("alert")
                .gap(scale::SPACE_2)
                .child(kit::toast(
                    &s,
                    Tone::Warning,
                    i18n_t("documents.confirmCancel"),
                    None,
                    false,
                ))
                .child(
                    row()
                        .w_full()
                        .justify_end()
                        .gap(scale::SPACE_2)
                        .child(
                            button(t, i18n_t("documents.discard"), ButtonKind::Primary)
                                .key("document-cancel-confirm-discard")
                                .on_press(|s: &mut S| {
                                    s.document_mut().dispatch(DocumentAction::ConfirmCancel);
                                }),
                        )
                        .child(
                            button(t, i18n_t("documents.keepEditing"), ButtonKind::Ghost)
                                .key("document-cancel-confirm-keep")
                                .on_press(|s: &mut S| {
                                    s.document_mut().dispatch(DocumentAction::DismissConfirm);
                                }),
                        ),
                ),
        );
    }
    if doc.confirm_reload {
        pane = pane.child(
            col()
                .key("document-reload-confirm")
                .w_full()
                .role("alert")
                .gap(scale::SPACE_2)
                .child(kit::toast(
                    &s,
                    Tone::Warning,
                    i18n_t("documents.confirmReload"),
                    None,
                    false,
                ))
                .child(
                    row()
                        .w_full()
                        .justify_end()
                        .gap(scale::SPACE_2)
                        .child(
                            button(t, i18n_t("documents.reloadAnyway"), ButtonKind::Primary)
                                .key("document-reload-confirm-discard")
                                .on_press(|s: &mut S| {
                                    s.document_mut().dispatch(DocumentAction::ConfirmReload);
                                }),
                        )
                        .child(
                            button(t, i18n_t("documents.keepEditing"), ButtonKind::Ghost)
                                .key("document-reload-confirm-keep")
                                .on_press(|s: &mut S| {
                                    s.document_mut().dispatch(DocumentAction::DismissConfirm);
                                }),
                        ),
                ),
        );
    }

    match view.mode {
        DocumentMode::Read => {
            if view.is_empty {
                pane = pane.child(
                    col()
                        .w_full()
                        .padding(if compact { scale::SPACE_4 } else { 28.0 })
                        .radius(14.0)
                        .fill(t.surface_1)
                        .border(1.0, t.border_subtle)
                        .child(empty_state(
                            t,
                            &i18n_t("documents.blankTitle"),
                            &if view.can_edit {
                                i18n_t("documents.emptyHintEditable")
                            } else {
                                i18n_t("documents.emptyHintReadOnly")
                            },
                        )),
                );
            } else {
                let mut read_card = col()
                    .key("document-read-body")
                    .w_full()
                    .padding(if compact { scale::SPACE_4 } else { 28.0 })
                    .fill(t.surface_1);
                read_card = s.radius(read_card, kit::Radius::Feature);
                read_card = s.border(read_card, kit::BorderKind::Subtle);
                if s.is_handdrawn() {
                    read_card = s.lift(read_card, 2.0);
                }
                pane = pane.child(read_card.child(rich_markdown::<S, _>(
                    &s,
                    &doc.body_markdown,
                    |s: &mut S, href: &str, safety: LinkSafety, tx: &mut Tx| {
                        handle_link(&mut s.document_mut().pending_link, href, safety, tx);
                    },
                )));
            }
        }
        DocumentMode::Preview => {
            let mut preview_card = col()
                .key("document-preview-body")
                .w_full()
                .padding(if compact { scale::SPACE_4 } else { 28.0 })
                .fill(t.surface_1);
            preview_card = s.radius(preview_card, kit::Radius::Feature);
            preview_card = s.border(preview_card, kit::BorderKind::Subtle);
            if s.is_handdrawn() {
                preview_card = s.lift(preview_card, 2.0);
            }
            pane = pane.child(preview_card.child(rich_markdown::<S, _>(
                &s,
                &doc.body_edit.text,
                |s: &mut S, href: &str, safety: LinkSafety, tx: &mut Tx| {
                    handle_link(&mut s.document_mut().pending_link, href, safety, tx);
                },
            )));
        }
        DocumentMode::Edit => {
            // Formatting toolbar (selection-aware, shared Markdown editor).
            let mut toolbar = row()
                .key("document-toolbar")
                .w_full()
                .gap(4.0)
                .items_center();
            for action in MarkdownFormatAction::TOOLBAR {
                let label = action.glyph().to_owned();
                let full_label = action
                    .shortcut()
                    .map(|shortcut| format!("{} ({shortcut})", action_label_i18n(action)))
                    .unwrap_or_else(|| action_label_i18n(action));
                toolbar = toolbar.child(
                    button(t, label, ButtonKind::Ghost)
                        .key(format!("md-toolbar-{:?}", action).to_lowercase())
                        .label(full_label)
                        .h(28.0)
                        .px(8.0)
                        .on_press(move |s: &mut S| {
                            let doc = s.document_mut();
                            let result = apply_markdown_format(
                                &doc.body_edit.text,
                                doc.body_edit.anchor,
                                doc.body_edit.focus,
                                action,
                            );
                            let (anchor, focus) = (result.selection_start, result.selection_end);
                            doc.edit_body(&result.value);
                            doc.body_edit.anchor = anchor;
                            doc.body_edit.focus = focus;
                        }),
                );
            }
            pane = pane.child(toolbar);

            if let Some(error) = &view.title_error {
                pane = pane.child(text(error).font(t.label()).color(t.danger));
            }
            let body_field = text_input(&doc.body_edit, t.body())
                .key("document-body-input")
                .label(&i18n_t("documents.bodyLabel"))
                .placeholder(&i18n_t("documents.bodyPlaceholder"), t.text_tertiary)
                .color(t.text_primary)
                .w_full()
                .min_h(if compact { 240.0 } else { 380.0 })
                .padding(scale::SPACE_3)
                .radius(scale::RADIUS_LG)
                .fill(t.surface_inset)
                .border(1.0, t.border_subtle)
                .on_edit(|s: &mut S| s.document_mut().body_edit_input());
            if let Some(error) = &view.body_error {
                pane = pane.child(text(error).font(t.label()).color(t.danger));
            }
            pane = pane.child(body_field);

            let title_color = if view.title_length > view.title_limit {
                t.danger
            } else {
                t.text_tertiary
            };
            let body_color = if view.body_bytes > view.body_limit {
                t.danger
            } else {
                t.text_tertiary
            };
            pane = pane.child(
                row()
                    .w_full()
                    .justify_between()
                    .gap(scale::SPACE_3)
                    .child(
                        text(i18n_tr(
                            "documents.titleCounter",
                            &[
                                ("count", &view.title_length.to_string()),
                                ("limit", &view.title_limit.to_string()),
                            ],
                        ))
                        .font(t.label())
                        .color(title_color),
                    )
                    .child(
                        text(i18n_tr(
                            "documents.bytesCounter",
                            &[
                                ("count", &view.body_bytes.to_string()),
                                ("limit", &view.body_limit.to_string()),
                            ],
                        ))
                        .font(t.label())
                        .color(body_color),
                    ),
            );

            if matches!(
                doc.status,
                DocumentSaveStatus::Pending
                    | DocumentSaveStatus::Saved
                    | DocumentSaveStatus::Conflict
            ) {
                let message = document_status_message(doc);
                pane = pane.child(text(message).font(t.label()).color(
                    if doc.status == DocumentSaveStatus::Conflict {
                        t.warning
                    } else {
                        t.text_secondary
                    },
                ));
            }
            if !doc.can_edit {
                pane = pane.child(caption(t, &i18n_t("documents.readOnlyNote")));
            }
        }
    }

    if view.mode == DocumentMode::Read && !view.can_edit {
        pane = pane.child(
            row().w_full().child(
                danger_button(t, &i18n_t("documents.readOnly"))
                    .key("document-read-only")
                    .h(28.0),
            ),
        );
    }

    pane
}
