use super::*;

pub(crate) fn comment_row<S: ProjectsHost>(
    host: &S,
    ws: &crate::controller::ProjectWorkspace,
    t: &ChatTokens,
    comment: &TaskComment,
) -> El {
    let state = host.projects();
    let s = kit_style(t, true);
    let mut r = Card::new()
        .variant(CardVariant::Inset)
        .padding(CardPadding::None)
        .gap(4.0)
        .build(&s)
        .key(format!("comment-{}", comment.id))
        .w_full()
        .padding(scale::SPACE_2)
        .corners(s.corners(Radius::Sm));
    let author = if comment.author_display_name.is_empty() {
        comment.author_id.clone()
    } else {
        comment.author_display_name.clone()
    };
    let initials = initials_of(&author);
    let mut head = row().w_full().gap(scale::SPACE_2).items_center();
    head = head
        .child(avatar(&s, initials, kit::AvatarSize::Xs, None, true))
        .child(text(author).font(s.ui(12.0, 560.0)).color(t.text_primary))
        .child(
            text(timestamp_to_iso_date(comment.created_at.as_ref()))
                .font(s.mono(9.5, 450.0))
                .color(t.text_tertiary)
                .grow(1.0),
        );
    if comment.deleted_at.is_none() {
        let id = comment.id.clone();
        let author_id = comment.author_id.clone();
        let viewer_id = state.viewer_id.as_deref().unwrap_or("");
        let can_delete = data_can_delete_comment(&ws.permissions, viewer_id, &author_id);
        let version = comment.version;
        if can_delete {
            head = head.child(
                kit_button(&s, "Delete", ButtonVariant::Ghost, ButtonSize::Sm)
                    .key(format!("comment-delete-{}", comment.id))
                    .label("Delete comment")
                    .h(24.0)
                    .px(6.0)
                    .on_press(move |s: &mut S| {
                        s.queue_delete_comment(id.clone(), version, author_id.clone());
                    }),
            );
        }
    }
    r = r.child(head);
    let body = if comment.deleted_at.is_some() {
        "Comment deleted".to_string()
    } else {
        comment.body_markdown.clone()
    };
    r.child(
        text(body)
            .font(s.ui(12.5, 400.0))
            .color(if comment.deleted_at.is_some() {
                t.text_tertiary
            } else {
                t.text_secondary
            })
            .wrap(),
    )
}

/// Same predicate as the server/RBAC contract: own comment or moderator/admin.
pub fn data_can_delete_comment(
    perms: &CallerPermissions,
    viewer_id: &str,
    author_id: &str,
) -> bool {
    crate::permissions::can_delete_comment(perms, viewer_id, author_id, false)
}

pub(crate) fn meta_row(
    s: &Style,
    t: &ChatTokens,
    label: &str,
    value: String,
    value_color: rune::Color,
    key: &str,
) -> El {
    row()
        .key(key)
        .w_full()
        .gap(scale::SPACE_2)
        .items_center()
        .child(
            text(label)
                .font(s.mono(9.5, 500.0))
                .color(t.text_tertiary)
                .w(78.0),
        )
        .child(
            text(value)
                .font(s.ui(12.5, 400.0))
                .color(value_color)
                .grow(1.0)
                .min_w(0.0)
                .wrap(),
        )
}
