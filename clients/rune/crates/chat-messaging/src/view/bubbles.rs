use super::*;

pub(super) fn attachment_card<S: MessagingHost>(
    state: &S,
    t: &ChatTokens,
    attachment: &proto::Attachment,
    _mine: bool,
) -> El {
    let m = state.messaging();
    let url = m.attachment_url(attachment);
    let url_host = url::Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_owned));
    let ready = !url.is_empty();
    let status = if ready {
        match url_host.as_deref() {
            Some(host) => format!("Download ready · {host}"),
            None => "Download ready".into(),
        }
    } else {
        "Download link expired".into()
    };
    let s = Style::from_tokens(t);
    let meta = format!(
        "{} · {} · {}",
        format_size(attachment.size),
        attachment.content_type,
        status
    );
    let mut card = kit::attachment_card(
        &s,
        attachment.filename.clone(),
        meta,
        if ready {
            kit::AttachmentStatus::Ready
        } else {
            kit::AttachmentStatus::Failed
        },
    )
    .key(format!("attachment-{}", attachment.id));
    if !attachment.id.is_empty() {
        let attachment_id = attachment.id.clone();
        let label = if ready { "New link" } else { "Refresh" };
        card = card.child(
            button(t, label, ButtonKind::Ghost)
                .key(format!("refresh-attachment-{}", attachment.id))
                .h(24.0)
                .px(6.0)
                .on_press(dispatch::<S>(Action::RefreshAttachment { attachment_id })),
        );
    }
    card
}

pub(super) fn pending_bubble<S: MessagingHost>(
    state: &S,
    t: &ChatTokens,
    pending: &chat_core::store::PendingSend,
    _compact: bool,
) -> El {
    let m = state.messaging();
    let sending = m.is_sending(&pending.client_message_id);
    let error = m.send_error(&pending.client_message_id);
    let status = if let Some(err) = error {
        format!("Not sent · {}", err.message)
    } else if sending {
        "Sending…".to_owned()
    } else {
        "Queued".to_owned()
    };
    let mut content =
        col()
            .w_full()
            .gap(2.0)
            .child(
                text(format!("You · {status}"))
                    .font(t.section())
                    .color(if error.is_some() {
                        t.warning
                    } else {
                        t.bubble_mine_fg
                    }),
            );
    if !pending.text.is_empty() {
        content = content.child(
            text(&pending.text)
                .font(t.body())
                .color(t.bubble_mine_fg)
                .wrap(),
        );
    }
    if !pending.attachment_ids.is_empty() {
        content = content.child(
            text(format!("{} attachment(s)", pending.attachment_ids.len()))
                .font(t.section())
                .color(t.bubble_mine_fg),
        );
    }
    let mut actions = row().gap(scale::SPACE_1);
    if error.is_some() || !sending {
        let client_id = pending.client_message_id.clone();
        actions = actions.child(
            button(t, "Retry", ButtonKind::Secondary)
                .key(format!("pending-retry-{}", pending.client_message_id))
                .h(24.0)
                .on_press(dispatch::<S>(Action::RetryPending {
                    client_message_id: client_id,
                })),
        );
    }
    let client_id = pending.client_message_id.clone();
    actions = actions.child(
        button(t, "Dismiss", ButtonKind::Ghost)
            .key(format!("pending-dismiss-{}", pending.client_message_id))
            .h(24.0)
            .on_press(dispatch::<S>(Action::DismissPending {
                client_message_id: client_id,
            })),
    );
    content = content.child(actions);
    let s = Style::from_tokens(t).compact(true);
    kit::MessageBubble::new("You", "", "", "")
        .own(true)
        .compact(true)
        .content(content)
        .build(&s)
        .key(format!("pending-{}", pending.client_message_id))
}

pub(super) fn upload_chip<S: MessagingHost>(
    state: &S,
    t: &ChatTokens,
    item: &crate::upload::UploadItem,
) -> El {
    let _ = state;
    let s = Style::from_tokens(t);
    let status = match item.stage {
        crate::upload::UploadStage::Ready => kit::AttachmentStatus::Ready,
        crate::upload::UploadStage::Failed | crate::upload::UploadStage::Canceled => {
            kit::AttachmentStatus::Failed
        }
        _ => kit::AttachmentStatus::Pending,
    };
    let mut chip = col()
        .key(format!("attachment-chip-{}", item.local_id))
        .gap(4.0);
    chip = chip.child(kit::attachment_card(
        &s,
        item.filename.clone(),
        format!(
            "{} · {} · {}",
            format_size(item.size),
            item.content_type,
            item.stage.label()
        ),
        status,
    ));
    if item.stage == crate::upload::UploadStage::Uploading
        || item.stage == crate::upload::UploadStage::Completing
    {
        let pct = (item.progress() * 100.0).round() as u32;
        chip = chip.child(
            row()
                .gap(scale::SPACE_2)
                .items_center()
                .child(kit::progress_bar(
                    &s,
                    160.0,
                    item.progress(),
                    kit::Tone::Accent,
                ))
                .child(
                    text(format!("{pct}%"))
                        .font(t.section())
                        .color(t.text_secondary),
                ),
        );
    }
    if let Some(err) = &item.error {
        chip = chip.child(text(err).font(t.section()).color(t.danger).wrap());
    }
    let local_id = item.local_id.clone();
    let mut actions = row().gap(scale::SPACE_1);
    if item.can_retry() {
        actions = actions.child(
            button(t, "Retry", ButtonKind::Secondary)
                .key(format!("upload-retry-{}", item.local_id))
                .h(24.0)
                .on_press(dispatch::<S>(Action::RetryUpload {
                    local_id: local_id.clone(),
                })),
        );
    }
    if item.is_active() || item.stage == crate::upload::UploadStage::Pending {
        actions = actions.child(
            button(t, "Cancel", ButtonKind::Ghost)
                .key(format!("upload-cancel-{}", item.local_id))
                .h(24.0)
                .on_press(dispatch::<S>(Action::CancelUpload {
                    local_id: local_id.clone(),
                })),
        );
    }
    actions = actions.child(
        button(t, "Remove", ButtonKind::Ghost)
            .key(format!("upload-remove-{}", item.local_id))
            .h(24.0)
            .on_press(dispatch::<S>(Action::RemoveUpload {
                local_id: local_id.clone(),
            })),
    );
    chip.child(actions)
}
