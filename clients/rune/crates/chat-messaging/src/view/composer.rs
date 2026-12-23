use super::*;

pub(super) fn composer<S: MessagingHost>(
    state: &S,
    t: &ChatTokens,
    room: &proto::Room,
    compact: bool,
) -> El {
    let m = state.messaging();
    let mut section = col()
        .key("composer-section")
        .w_full()
        .fill(t.surface_0)
        .px(if compact { 12.0 } else { 16.0 })
        .pt(if compact { 4.0 } else { 6.0 })
        .pb(if compact { 8.0 } else { 12.0 })
        .gap(6.0);

    // Reply banner.
    if let Some(reply_id) = m.reply_to.as_deref() {
        let snippet = m
            .store
            .message(&room.id, reply_id)
            .map(|msg| {
                let plain = markdown::markdown_to_plain(&msg.text);
                if plain.is_empty() {
                    msg.attachments
                        .first()
                        .map(|a| a.filename.clone())
                        .unwrap_or_else(|| "attachment".into())
                } else {
                    plain
                }
            })
            .unwrap_or_else(|| "Original message".into());
        let snippet: String = if snippet.chars().count() > 100 {
            format!("{}…", snippet.chars().take(100).collect::<String>())
        } else {
            snippet
        };
        section = section.child(
            row()
                .key("reply-banner")
                .w_full()
                .gap(scale::SPACE_2)
                .items_center()
                .justify_between()
                .padding(scale::SPACE_2)
                .radius(scale::RADIUS_MD)
                .fill(t.surface_2)
                .child(
                    text(format!("Replying to: {snippet}"))
                        .font(t.section())
                        .color(t.text_secondary)
                        .truncate(),
                )
                .child(
                    button(t, "Cancel", ButtonKind::Ghost)
                        .key("reply-cancel")
                        .h(24.0)
                        .on_press(dispatch::<S>(Action::SetReply { message_id: None })),
                ),
        );
    }

    // Upload chips.
    let uploads: Vec<&crate::upload::UploadItem> =
        m.uploads.iter().filter(|u| u.room_id == room.id).collect();
    if !uploads.is_empty() {
        let mut chips = col().key("attachment-chips").w_full().gap(scale::SPACE_2);
        for item in uploads {
            chips = chips.child(upload_chip(state, t, item));
        }
        section = section.child(chips);
    }

    // Inline edit editor.
    if m.edit_target.is_some() {
        let edit_row = row()
            .key("edit-banner")
            .w_full()
            .gap(scale::SPACE_2)
            .items_center()
            .padding(scale::SPACE_2)
            .radius(scale::RADIUS_MD)
            .fill(t.surface_2)
            .child(
                text_input(&m.edit_text, t.body())
                    .key("edit-input")
                    .placeholder("Edit message", t.text_tertiary)
                    .color(t.text_primary)
                    .grow(1.0)
                    .min_w(0.0)
                    .h(36.0)
                    .padding(scale::SPACE_2)
                    .radius(scale::RADIUS_MD)
                    .fill(t.surface_inset)
                    .border(1.0, t.border_subtle)
                    .on_edit(|s: &mut S| &mut s.messaging_mut().edit_text)
                    .on_submit(|s: &mut S, _tx: &mut Tx| s.messaging_mut().submit_current_edit()),
            )
            .child(
                button(t, "Save", ButtonKind::Primary)
                    .key("edit-save")
                    .h(32.0)
                    .on_press(dispatch::<S>(Action::SubmitEdit {
                        text: m.edit_text.text.clone(),
                    })),
            )
            .child(
                button(t, "Cancel", ButtonKind::Ghost)
                    .key("edit-cancel")
                    .h(32.0)
                    .on_press(dispatch::<S>(Action::CancelEdit)),
            );
        section = section.child(edit_row);
    }

    let has_ready = m
        .uploads
        .iter()
        .any(|u| u.room_id == room.id && u.stage == crate::upload::UploadStage::Ready);
    let can_send = !m.composer.text.trim().is_empty() || has_ready;
    let s = Style::from_tokens(t).compact(compact);
    let send = KitButton::new("Send")
        .variant(if can_send {
            ButtonVariant::Primary
        } else {
            ButtonVariant::Subtle
        })
        .size(if compact {
            ButtonSize::Lg
        } else {
            ButtonSize::Sm
        })
        .leading(icons::SEND)
        .disabled(!can_send)
        .build(&s)
        .key("send-button")
        .h(if compact { 44.0 } else { 32.0 })
        .on_press(dispatch::<S>(Action::SendMessage {
            text: m.composer.text.clone(),
        }));

    // Formatting toolbar: mirrors the web MarkdownEditor header (compact,
    // quiet labels, Preview affordance on the trailing edge).
    let toolbar = row()
        .key("composer-toolbar")
        .w_full()
        .px(6.0)
        .pt(6.0)
        .gap(2.0)
        .items_center()
        .child(
            row()
                .gap(4.0)
                .items_center()
                .child(
                    text("B")
                        .font(t.mono(11.0, 600.0))
                        .color(t.text_primary)
                        .px(5.0),
                )
                .child(
                    text("I")
                        .font(t.mono(11.0, 500.0))
                        .color(t.text_secondary)
                        .px(5.0),
                )
                .child(
                    text("S")
                        .font(t.mono(11.0, 500.0))
                        .color(t.text_secondary)
                        .px(5.0),
                )
                .child(
                    text("`")
                        .font(t.mono(11.0, 500.0))
                        .color(t.text_secondary)
                        .px(5.0),
                )
                .child(
                    text("{ }")
                        .font(t.mono(10.0, 500.0))
                        .color(t.text_secondary)
                        .px(5.0),
                )
                .child(text("Link").font(t.label()).color(t.text_secondary).px(4.0))
                .child(
                    text("Quote")
                        .font(t.label())
                        .color(t.text_secondary)
                        .px(4.0),
                )
                .child(
                    text("• List")
                        .font(t.label())
                        .color(t.text_secondary)
                        .px(4.0),
                )
                .child(
                    text("1.")
                        .font(t.mono(10.0, 500.0))
                        .color(t.text_secondary)
                        .px(5.0),
                ),
        )
        .child(el().grow(1.0))
        .child(
            row()
                .gap(4.0)
                .items_center()
                .child(icons::glyph(icons::FILE_TEXT, 12.0, t.text_secondary))
                .child(text("Preview").font(t.caption()).color(t.text_secondary)),
        );

    let editor = col().key("composer-editor").w_full().child(toolbar).child(
        text_input(&m.composer, t.body())
            .key("composer-input")
            .label(if room.name.is_empty() {
                "Write a message".to_owned()
            } else {
                format!("Message #{}", room.name)
            })
            .placeholder(
                if room.name.is_empty() {
                    "Write a message".to_owned()
                } else {
                    format!("Message #{}", room.name)
                },
                t.text_tertiary,
            )
            .color(t.text_primary)
            .w_full()
            .min_h(if compact { 44.0 } else { 48.0 })
            .px(6.0)
            .py(6.0)
            .radius(scale::RADIUS_SM)
            .fill(t.surface_1)
            .on_edit(|s: &mut S| &mut s.messaging_mut().composer)
            .on_submit(|s: &mut S, _tx: &mut Tx| s.messaging_mut().send_current_composer()),
    );
    let mut comp = kit::Composer::new(editor, send)
        .hint("Enter to send · Shift + Enter newline")
        .tool(
            Tooltip::label("Attach file").side(TooltipSide::Top).attach(
                kit::IconButton::new(icons::PAPERCLIP, "Attach file")
                    .size(28.0)
                    .build(&s)
                    .key("composer-attach"),
            ),
        )
        .tool(
            Tooltip::label("Emoji").side(TooltipSide::Top).attach(
                kit::IconButton::new(icons::SMILE, "Emoji")
                    .size(28.0)
                    .build(&s)
                    .key("composer-emoji"),
            ),
        );
    let text_len = m.composer.text.len();
    if text_len * 5 >= crate::limits::MAX_MESSAGE_TEXT_BYTES * 4 {
        comp = comp.counter(format!(
            "{text_len} / {}",
            crate::limits::MAX_MESSAGE_TEXT_BYTES
        ));
    }
    let input = comp.build(&s).key("composer");

    let dropzone = col()
        .key("composer-dropzone")
        .w_full()
        .gap(3.0)
        .accepts_files(|_| true)
        .on_drop_files(|s: &mut S, files: &[std::path::PathBuf], _tx: &mut Tx| {
            let picked: Vec<PickedFile> = files
                .iter()
                .map(|path| PickedFile::from_path(path.clone()))
                .collect();
            s.messaging_mut().attach_files(picked);
        })
        .child(input);
    section = section.child(dropzone);
    section
}
