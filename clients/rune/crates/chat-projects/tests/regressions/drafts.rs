use super::*;

#[test]
fn create_task_keeps_draft_and_stable_ids_until_ack_or_reject() {
    let mut state = state_with(Some("u1"), WorkspaceRole::Member, project("p1"), vec![]);
    state.drafts.new_task_title = rune::TextEdit::new("  New task  ");
    state.drafts.new_task_due = rune::TextEdit::new("2026-12-31");
    state.drafts.new_task_section = Some("s1".into());
    state.apply_action(ProjectsAction::SubmitNewTask);
    let cmds = state.drain_commands();
    let (req_id, client_task_id, assignee) = match cmds.as_slice() {
        [
            ProjectsCommand::CreateTask {
                client_request_id,
                client_task_id,
                assignee_id,
                ..
            },
        ] => (
            client_request_id.clone(),
            client_task_id.clone(),
            assignee_id.clone(),
        ),
        other => panic!("expected CreateTask, got {other:?}"),
    };
    assert_eq!(assignee, "", "viewer is not forced as assignee");
    assert_eq!(state.drafts.new_task_title.text, "New task");
    assert_eq!(state.drafts.new_task_due.text, "2026-12-31");
    assert_eq!(state.pending_task_create.as_ref().unwrap().0, req_id);

    // Double submit is ignored while pending.
    state.apply_action(ProjectsAction::SubmitNewTask);
    assert!(state.drain_commands().is_empty());

    // Reject keeps the draft for retry.
    state.apply_action(ProjectsAction::RejectCreateTask {
        request_id: req_id.clone(),
        error: ProjectError::from_reason("unavailable", "offline"),
    });
    assert_eq!(state.drafts.new_task_title.text, "New task");
    assert!(state.pending_task_create.is_none());

    // Ack clears the draft after success.
    state.pending_task_create = Some((req_id.clone(), client_task_id));
    state.apply_action(ProjectsAction::AckCreateTask {
        request_id: req_id,
        task_id: "t-new".into(),
    });
    assert!(state.drafts.new_task_title.text.is_empty());
    assert!(state.drafts.new_task_due.text.is_empty());
}

#[test]
fn create_project_keeps_draft_until_ack_and_has_stable_id() {
    let mut state = ProjectsState::new("w1", Some("u1".into()), WorkspaceRole::Member);
    state.drafts.new_project_name = rune::TextEdit::new("New Ops");
    state.drafts.new_project_key = rune::TextEdit::new("OPS2");
    state.apply_action(ProjectsAction::SubmitNewProject);
    let cmds = state.drain_commands();
    let req_id = match cmds.as_slice() {
        [
            ProjectsCommand::CreateProject {
                client_request_id, ..
            },
        ] => client_request_id.clone(),
        other => panic!("expected CreateProject, got {other:?}"),
    };
    assert_eq!(state.drafts.new_project_name.text, "New Ops");
    state.apply_action(ProjectsAction::SubmitNewProject);
    assert!(state.drain_commands().is_empty());
    state.apply_action(ProjectsAction::RejectCreateProject {
        request_id: req_id.clone(),
        error: ProjectError::from_reason("unavailable", "timed out"),
    });
    assert_eq!(state.drafts.new_project_name.text, "New Ops");
    state.pending_project_create = Some(req_id.clone());
    state.apply_action(ProjectsAction::AckCreateProject { request_id: req_id });
    assert!(state.drafts.new_project_name.text.is_empty());
}
