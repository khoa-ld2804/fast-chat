//! Workspace general, members, permissions and audit panels.

use super::labels::*;
use super::shared::*;
use super::*;

pub(super) fn workspace_general_panel<S: SettingsHost + 'static>(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let Some(workspace) = state.active_workspace() else {
        return col()
            .key("settings-workspace-panel")
            .w_full()
            .gap(scale::SPACE_4)
            .child(panel_header(
                tokens,
                &t(lang, "settings.workspaceTitle"),
                &t(lang, "settings.noWorkspaceLoaded"),
            ))
            .child(empty_state(
                tokens,
                &t(lang, "settings.noWorkspace"),
                &t(lang, "settings.noWorkspaceBody"),
            ));
    };
    let draft = state
        .workspace_draft
        .clone()
        .unwrap_or_else(|| crate::workspace::WorkspaceGeneralDraft::from_workspace(workspace));

    let mut switcher = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for ws in &state.workspaces {
        let active = state.active_workspace_id.as_deref() == Some(ws.id.as_str());
        switcher = switcher.child(choice::<S>(
            tokens,
            format!("{} ({})", ws.name, workspace_role_label(lang, &ws.role)),
            active,
            format!("settings-workspace-{}", ws.id),
            Action::SelectWorkspace(ws.id.clone()),
        ));
    }

    let mut tones = row().w_full().flex_wrap().gap(scale::SPACE_1);
    for tone in WORKSPACE_TONES {
        tones = tones.child(choice::<S>(
            tokens,
            tone,
            draft.tone == tone,
            format!("settings-workspace-tone-{tone}"),
            Action::UpdateWorkspaceDraft(crate::workspace::WorkspaceGeneralDraft {
                tone: tone.to_owned(),
                ..draft.clone()
            }),
        ));
    }

    col()
        .key("settings-workspace-panel")
        .w_full()
        .gap(scale::SPACE_4)
        .child(panel_header(
            tokens,
            &t(lang, "settings.workspaceTitle"),
            &t(lang, "settings.workspaceDescription"),
        ))
        .child(
            card(tokens)
                .w_full()
                .child(switcher)
                .child(
                    row()
                        .w_full()
                        .items_center()
                        .gap(scale::SPACE_2)
                        .child(avatar(tokens, workspace.initials.clone(), scale::AVATAR_MD))
                        .child(
                            text(tr(
                                lang,
                                "settings.workspaceSummary",
                                &[
                                    ("name", &workspace.name),
                                    ("members", &workspace.member_count.to_string()),
                                    ("owner", &workspace.owner_id),
                                ],
                            ))
                            .font(tokens.body())
                            .color(tokens.text_secondary)
                            .wrap(),
                        )
                        .child(badge(
                            tokens,
                            workspace_role_label(lang, &workspace.role),
                            true,
                        )),
                )
                .child(field_row(
                    tokens,
                    &t(lang, "settings.fieldName"),
                    &draft.name,
                ))
                .child(field_row(
                    tokens,
                    &t(lang, "settings.fieldInitials"),
                    &draft.initials,
                ))
                .child(
                    text(t(lang, "settings.fieldTone"))
                        .font(tokens.section())
                        .color(tokens.text_tertiary),
                )
                .child(tones)
                .child(field_row(
                    tokens,
                    &t(lang, "settings.fieldDomain"),
                    &draft.domain,
                ))
                .child(field_row(
                    tokens,
                    &t(lang, "settings.fieldInviteCode"),
                    &draft.invite_code,
                ))
                .child(
                    row()
                        .gap(scale::SPACE_2)
                        .child(press::<S>(
                            button(tokens, t(lang, "common.save"), ButtonVariant::Primary)
                                .key("settings-save-workspace"),
                            Action::SaveWorkspaceGeneralDraft,
                        ))
                        .child(badge(
                            tokens,
                            if workspace.can_edit_general() {
                                t(lang, "settings.editableByRole")
                            } else {
                                t(lang, "settings.readOnlyRole")
                            },
                            workspace.can_edit_general(),
                        )),
                ),
        )
        .child(caption(tokens, t(lang, "settings.workspaceWireNote")))
}

pub(super) fn members_panel(state: &SettingsState, tokens: &ChatTokens, lang: LanguageId) -> El {
    let detail = match state.active_workspace() {
        Some(workspace) => tr(
            lang,
            "settings.membersDetail",
            &[
                ("name", &workspace.name),
                ("members", &workspace.member_count.to_string()),
                ("role", &workspace_role_label(lang, &workspace.role)),
                ("owner", &workspace.owner_id),
            ],
        ),
        None => t(lang, "settings.membersEmpty"),
    };
    info_panel(tokens, lang, "settings.members", &detail).key("settings-members-panel")
}

pub(super) fn permissions_panel(
    state: &SettingsState,
    tokens: &ChatTokens,
    lang: LanguageId,
) -> El {
    let detail = match state.active_workspace() {
        Some(workspace) => {
            let access = if workspace.can_edit_general() {
                t(lang, "settings.permissionsEdit")
            } else {
                t(lang, "settings.permissionsRead")
            };
            tr(
                lang,
                "settings.permissionsDetail",
                &[
                    ("role", &workspace_role_label(lang, &workspace.role)),
                    ("raw", &workspace.role),
                    ("access", &access),
                ],
            )
        }
        None => t(lang, "settings.permissionsEmpty"),
    };
    info_panel(tokens, lang, "settings.permissions", &detail).key("settings-permissions-panel")
}
