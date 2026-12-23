use super::*;

// ------------------------------ C4/H12 RBAC ------------------------------

#[test]
fn comment_delete_rbac_matrix_author_moderator_admin_viewer_editor() {
    let mut ctx = ProjectAccessContext {
        visibility: ProjectVisibility::Workspace,
        role: Some(ProjectRole::Viewer),
        is_workspace_member: true,
        is_workspace_admin: false,
        archived: false,
    };
    let viewer = permissions_for(ctx);
    assert!(!can_delete_comment(&viewer, "viewer", "author", false));
    assert!(!data_can_delete_comment(&viewer, "viewer", "author"));

    ctx.role = Some(ProjectRole::Editor);
    let editor = permissions_for(ctx);
    assert!(!can_delete_comment(&editor, "editor", "author", false));
    assert!(!data_can_delete_comment(&editor, "editor", "author"));
    assert!(can_delete_comment(&editor, "author", "author", false));
    assert!(data_can_delete_comment(&editor, "author", "author"));
    assert!(!can_delete_comment(&editor, "author", "author", true));

    ctx.role = Some(ProjectRole::Lead);
    let lead = permissions_for(ctx);
    assert!(can_delete_comment(&lead, "lead", "author", false));
    assert!(data_can_delete_comment(&lead, "lead", "author"));

    ctx.role = None;
    ctx.is_workspace_admin = true;
    let admin = permissions_for(ctx);
    assert!(can_delete_comment(&admin, "admin", "author", false));
    assert!(data_can_delete_comment(&admin, "admin", "author"));
}

#[test]
fn queue_delete_comment_uses_shared_rbac_predicate() {
    let mut state = state_with(
        Some("u1"),
        WorkspaceRole::Member,
        project("p1"),
        vec![
            member("u1", ProjectRole::Editor),
            member("u2", ProjectRole::Editor),
        ],
    );
    let editor = permissions_for(ProjectAccessContext {
        visibility: ProjectVisibility::Workspace,
        role: Some(ProjectRole::Editor),
        is_workspace_member: true,
        is_workspace_admin: false,
        archived: false,
    });
    state.apply_action(ProjectsAction::SetPermissions(editor));
    state.queue_delete_comment("c-other".into(), 1, "u2".into());
    assert!(state.drain_commands().is_empty());
    state.queue_delete_comment("c-own".into(), 1, "u1".into());
    assert!(matches!(
        state.drain_commands().as_slice(),
        [ProjectsCommand::DeleteComment { comment_id, .. }] if comment_id == "c-own"
    ));

    // Viewer/editor cannot delete someone else's comment even if comment bit was set.
    let viewer = permissions_for(ProjectAccessContext {
        visibility: ProjectVisibility::Workspace,
        role: Some(ProjectRole::Viewer),
        is_workspace_member: true,
        is_workspace_admin: false,
        archived: false,
    });
    state.apply_action(ProjectsAction::SetPermissions(viewer));
    state.queue_delete_comment("c-other".into(), 1, "u2".into());
    assert!(state.drain_commands().is_empty());

    // Moderator (project lead) can delete any comment.
    state.apply_action(ProjectsAction::SetPermissions(lead_perms()));
    state.queue_delete_comment("c-other".into(), 1, "u2".into());
    assert!(matches!(
        state.drain_commands().as_slice(),
        [ProjectsCommand::DeleteComment { comment_id, .. }] if comment_id == "c-other"
    ));
}

fn lead_perms() -> chat_projects::permissions::CallerPermissions {
    permissions_for(ProjectAccessContext {
        visibility: ProjectVisibility::Workspace,
        role: Some(ProjectRole::Lead),
        is_workspace_member: true,
        is_workspace_admin: false,
        archived: false,
    })
}

#[test]
fn recompute_permissions_resolves_viewer_role_archive_visibility_and_admin() {
    let p = project("p1");
    // Stale server bitmask says full lead but member list says editor.
    let state = state_with(
        Some("u1"),
        WorkspaceRole::Member,
        p.clone(),
        vec![member("u1", ProjectRole::Editor)],
    );
    let ws = state.workspace().unwrap();
    assert!(ws.permissions.edit_tasks);
    assert!(!ws.permissions.manage_project);
    assert_eq!(ws.permissions.role, Some(ProjectRole::Editor));

    // Implicit viewer on a workspace project: can view/join, cannot edit.
    let state = state_with(
        Some("u1"),
        WorkspaceRole::Member,
        p.clone(),
        vec![member("other", ProjectRole::Editor)],
    );
    let ws = state.workspace().unwrap();
    assert!(ws.permissions.view);
    assert!(!ws.permissions.edit_tasks);
    assert!(!ws.permissions.comment);
    assert!(ws.permissions.join);

    // Private project hides itself from a non-member workspace member.
    let mut private = p.clone();
    private.visibility = ProjectVisibility::Private as i32;
    let state = state_with(
        Some("u1"),
        WorkspaceRole::Member,
        private,
        vec![member("other", ProjectRole::Editor)],
    );
    let ws = state.workspace().unwrap();
    assert!(!ws.permissions.view);
    assert!(!ws.permissions.edit_tasks);

    // Workspace admin acts as implicit lead.
    let state = state_with(Some("admin"), WorkspaceRole::Owner, p.clone(), vec![]);
    let ws = state.workspace().unwrap();
    assert!(ws.permissions.manage_project);
    assert!(ws.permissions.edit_tasks);
    assert_eq!(ws.permissions.role, Some(ProjectRole::Lead));

    // Archived project becomes read-only even for a lead.
    let mut archived = p;
    archived.status = ProjectStatus::Archived as i32;
    let state = state_with(
        Some("u1"),
        WorkspaceRole::Member,
        archived,
        vec![member("u1", ProjectRole::Lead)],
    );
    let ws = state.workspace().unwrap();
    assert!(ws.permissions.view);
    assert!(!ws.permissions.edit_tasks);
    assert!(!ws.permissions.manage_project);
    assert!(!ws.permissions.moderate_comments);
    // View access includes personal watch; from_bitmask no longer forces it.
    assert!(ws.permissions.watch);
}

#[test]
fn refresh_permissions_uses_stored_viewer() {
    let mut ws = ProjectWorkspace::new(
        view_for(project("p1"), vec![], vec![]),
        vec![member("u1", ProjectRole::Editor)],
        vec![],
    );
    ws.viewer_id = Some("u1".into());
    ws.refresh_permissions(WorkspaceRole::Member);
    assert!(ws.permissions.edit_tasks);
    assert!(!ws.permissions.manage_project);
    ws.members = vec![member("u1", ProjectRole::Lead)];
    ws.refresh_permissions(WorkspaceRole::Member);
    assert!(ws.permissions.manage_project);
}
