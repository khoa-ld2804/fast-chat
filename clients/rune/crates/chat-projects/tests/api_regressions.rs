//! Real `ProjectApi` regression tests over an in-process tonic server:
//! filter translation, multi-page pagination + repeated-cursor guards, and
//! member/error propagation (no swallowing member failures as empty lists).

use std::sync::Arc;

use chat_core::proto::{self, ListMyTasksResponse, ListProjectsResponse, ListTasksResponse};
use chat_projects::api::{CommandOutcome, filter_to_list_tasks_at};
use chat_projects::controller::ProjectsCommand;
use chat_projects::selectors::{AssigneeFilter, DueWindow, StatusFilter, TaskFilter};
use tonic::Status;

#[path = "api_regressions/mock.rs"]
mod mock;
use mock::*;

#[test]
fn filter_translation_is_exact_for_single_values_and_never_narrows_unsupported_filters() {
    // Single values are sent exactly; dates use inclusive due_before = yesterday.
    let filter = TaskFilter {
        query: "launch".into(),
        assignee: AssigneeFilter::User("u9".into()),
        label_ids: vec!["l1".into()],
        priorities: vec![proto::TaskPriority::High as i32],
        section_kind: Some(proto::SectionKind::Done),
        due: DueWindow::Overdue,
        status: StatusFilter::Completed,
    };
    let req = filter_to_list_tasks_at("p1", &filter, proto::TaskSort::Due as i32, "2026-03-01");
    assert_eq!(req.project_id, "p1");
    assert_eq!(req.assignee_id, "u9");
    assert_eq!(req.label_id, "l1");
    assert_eq!(req.priority, Some(proto::TaskPriority::High as i32));
    assert_eq!(req.status, proto::TaskStatusFilter::Completed as i32);
    assert_eq!(
        req.due_before, "2026-02-28",
        "overdue ends yesterday inclusive"
    );
    assert_eq!(req.due_after, "");
    assert_eq!(req.sort, proto::TaskSort::Due as i32);
    assert_eq!(req.limit, 200);
    assert_eq!(req.cursor, "");
    // Unsupported by proto -> left broad (fields absent) so local filtering applies.
    assert_eq!(req.section_id, "");

    // Multi-value filters must not silently narrow to the first value.
    let multi = TaskFilter {
        label_ids: vec!["l1".into(), "l2".into()],
        priorities: vec![
            proto::TaskPriority::Low as i32,
            proto::TaskPriority::Urgent as i32,
        ],
        assignee: AssigneeFilter::Me,
        due: DueWindow::None,
        ..Default::default()
    };
    let req = filter_to_list_tasks_at("p1", &multi, proto::TaskSort::Board as i32, "2026-03-01");
    assert_eq!(req.label_id, "");
    assert_eq!(req.priority, None);
    assert_eq!(req.assignee_id, "");
    assert_eq!(req.due_before, "");
    assert_eq!(req.due_after, "");
    assert_eq!(req.status, proto::TaskStatusFilter::Open as i32);

    // Unassigned also stays broad (local selector applies it).
    let unassigned = TaskFilter {
        assignee: AssigneeFilter::Unassigned,
        ..Default::default()
    };
    assert_eq!(
        filter_to_list_tasks_at("p1", &unassigned, 1, "2026-03-01").assignee_id,
        ""
    );
}

#[test]
fn filter_due_windows_and_status_map_with_fixed_today() {
    let today = "2024-03-01";
    let due = |window| {
        let filter = TaskFilter {
            due: window,
            ..Default::default()
        };
        filter_to_list_tasks_at("p1", &filter, 1, today)
    };
    let overdue = due(DueWindow::Overdue);
    assert_eq!(overdue.due_before, "2024-02-29");
    assert_eq!(overdue.due_after, "");
    let today_req = due(DueWindow::Today);
    assert_eq!(today_req.due_before, "2024-03-01");
    assert_eq!(today_req.due_after, "2024-03-01");
    let week = due(DueWindow::Week);
    assert_eq!(week.due_before, "2024-03-08");
    assert_eq!(week.due_after, "2024-03-01");
    let month = due(DueWindow::Month);
    assert_eq!(month.due_before, "2024-03-31");
    assert_eq!(month.due_after, "2024-03-01");
    let none = due(DueWindow::None);
    assert_eq!(none.due_before, "");
    assert_eq!(none.due_after, "");

    let all = TaskFilter {
        status: StatusFilter::All,
        ..Default::default()
    };
    assert_eq!(
        filter_to_list_tasks_at("p1", &all, 1, today).status,
        proto::TaskStatusFilter::All as i32
    );
}

#[tokio::test]
async fn list_all_projects_drains_pages_with_cursor_and_include_archived() {
    let shared = Arc::new(MockShared::default());
    shared.push_projects([
        ListProjectsResponse {
            projects: vec![project("p1"), project("p2")],
            next_cursor: "c2".into(),
        },
        ListProjectsResponse {
            projects: vec![project("p3")],
            next_cursor: String::new(),
        },
    ]);
    let (api, server) = start_mock(shared.clone()).await;
    let projects = api
        .list_all_projects("w1", true)
        .await
        .expect("drain projects");
    assert_eq!(
        projects.iter().map(|p| p.id.as_str()).collect::<Vec<_>>(),
        vec!["p1", "p2", "p3"]
    );
    let reqs = shared.project_requests.lock().unwrap().clone();
    assert_eq!(reqs.len(), 2);
    assert_eq!(reqs[0].workspace_id, "w1");
    assert!(reqs[0].include_archived);
    assert_eq!(reqs[0].cursor, "");
    assert_eq!(reqs[0].limit, 100);
    assert_eq!(reqs[1].cursor, "c2", "second page resumes from next_cursor");
    assert!(reqs[1].include_archived);
    server.abort();
}

#[tokio::test]
async fn list_all_projects_rejects_repeated_cursor_instead_of_looping() {
    let shared = Arc::new(MockShared::default());
    shared.push_projects([
        ListProjectsResponse {
            projects: vec![project("p1")],
            next_cursor: "loop".into(),
        },
        ListProjectsResponse {
            projects: vec![project("p2")],
            next_cursor: "loop".into(),
        },
    ]);
    let (api, server) = start_mock(shared.clone()).await;
    let err = api
        .list_all_projects("w1", false)
        .await
        .expect_err("repeated cursor must fail instead of infinite loop");
    assert_eq!(err.reason, "invalid_cursor");
    assert_eq!(shared.project_requests.lock().unwrap().len(), 2);
    server.abort();
}

#[tokio::test]
async fn task_and_my_task_pagination_drain_and_guard_repeated_cursors() {
    let shared = Arc::new(MockShared::default());
    shared.push_tasks([
        ListTasksResponse {
            tasks: vec![task("t1"), task("t2")],
            next_cursor: "t-c2".into(),
        },
        ListTasksResponse {
            tasks: vec![task("t3")],
            next_cursor: String::new(),
        },
    ]);
    shared.push_my_tasks([
        ListMyTasksResponse {
            tasks: vec![task("m1")],
            next_cursor: "m-c2".into(),
        },
        ListMyTasksResponse {
            tasks: vec![task("m2")],
            next_cursor: String::new(),
        },
    ]);
    let (api, server) = start_mock(shared.clone()).await;

    let filter = TaskFilter {
        priorities: vec![proto::TaskPriority::High as i32],
        label_ids: vec!["l1".into()],
        ..Default::default()
    };
    let req = filter_to_list_tasks_at("p1", &filter, 2, "2026-03-01");
    let tasks = api.fetch_all_tasks(req.clone()).await.expect("drain tasks");
    assert_eq!(
        tasks.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        vec!["t1", "t2", "t3"]
    );
    {
        let reqs = shared.task_requests.lock().unwrap();
        assert_eq!(reqs.len(), 2);
        assert_eq!(reqs[0].cursor, "");
        assert_eq!(reqs[0].project_id, "p1");
        assert_eq!(reqs[0].label_id, "l1");
        assert_eq!(reqs[0].priority, Some(proto::TaskPriority::High as i32));
        assert_eq!(reqs[1].cursor, "t-c2");
        assert_eq!(reqs[1].project_id, "p1");
        assert_eq!(reqs[1].label_id, "l1");
        assert_eq!(reqs[1].priority, Some(proto::TaskPriority::High as i32));
    }

    let mine = api
        .fetch_all_my_tasks("w1", proto::TaskStatusFilter::Open as i32)
        .await
        .expect("drain my tasks");
    assert_eq!(
        mine.iter().map(|t| t.id.as_str()).collect::<Vec<_>>(),
        vec!["m1", "m2"]
    );
    {
        let reqs = shared.my_task_requests.lock().unwrap();
        assert_eq!(reqs.len(), 2);
        assert_eq!(reqs[0].workspace_id, "w1");
        assert_eq!(reqs[0].cursor, "");
        assert_eq!(reqs[1].cursor, "m-c2");
        assert_eq!(reqs[1].status, proto::TaskStatusFilter::Open as i32);
    }

    // Repeated cursor on tasks fails loudly.
    shared.push_tasks([
        ListTasksResponse {
            tasks: vec![task("t9")],
            next_cursor: "same".into(),
        },
        ListTasksResponse {
            tasks: vec![task("t10")],
            next_cursor: "same".into(),
        },
    ]);
    let err = api
        .fetch_all_tasks(req)
        .await
        .expect_err("repeated task cursor must error");
    assert_eq!(err.reason, "invalid_cursor");

    // Repeated cursor on my tasks also fails loudly.
    shared.push_my_tasks([
        ListMyTasksResponse {
            tasks: vec![task("m9")],
            next_cursor: "same".into(),
        },
        ListMyTasksResponse {
            tasks: vec![task("m10")],
            next_cursor: "same".into(),
        },
    ]);
    let err = api
        .fetch_all_my_tasks("w1", 0)
        .await
        .expect_err("repeated my-task cursor must error");
    assert_eq!(err.reason, "invalid_cursor");
    server.abort();
}

#[tokio::test]
async fn load_project_propagates_member_errors_and_loads_members_on_success() {
    let shared = Arc::new(MockShared::default());
    *shared.members_status.lock().unwrap() = Some(Status::permission_denied("members hidden"));
    let (api, server) = start_mock(shared.clone()).await;

    let err = api
        .execute_command(ProjectsCommand::LoadProject {
            project_id: "p1".into(),
        })
        .await
        .expect_err("member error must not be swallowed as empty member list");
    assert_eq!(err.reason, "permission_denied");
    assert!(
        err.message.contains("members hidden"),
        "got {}",
        err.message
    );
    assert_eq!(shared.member_requests.lock().unwrap().len(), 1);
    assert_eq!(shared.member_requests.lock().unwrap()[0].project_id, "p1");

    // Success path returns fetched members alongside view/tasks.
    *shared.members_status.lock().unwrap() = None;
    *shared.members.lock().unwrap() = vec![
        member("u1", proto::ProjectMemberRole::Lead),
        member("u2", proto::ProjectMemberRole::Editor),
    ];
    shared
        .task_pages
        .lock()
        .unwrap()
        .push_back(ListTasksResponse::default());
    let outcome = api
        .execute_command(ProjectsCommand::LoadProject {
            project_id: "p1".into(),
        })
        .await
        .expect("load project");
    match outcome {
        CommandOutcome::ProjectWorkspace {
            view,
            members,
            tasks,
        } => {
            assert_eq!(view.project.unwrap().id, "p1");
            assert_eq!(members.len(), 2);
            assert_eq!(members[0].user_id, "u1");
            assert_eq!(members[1].role, proto::ProjectMemberRole::Editor as i32);
            assert!(tasks.is_empty());
        }
        other => panic!("unexpected outcome {other:?}"),
    }
    server.abort();
}

#[tokio::test]
async fn member_mutations_propagate_errors_and_return_server_results() {
    let shared = Arc::new(MockShared::default());
    let (api, server) = start_mock(shared.clone()).await;

    let added = api
        .set_project_member(proto::SetProjectMemberRequest {
            project_id: "p1".into(),
            user_id: "u2".into(),
            role: proto::ProjectMemberRole::Editor as i32,
            client_request_id: "req-1".into(),
        })
        .await
        .expect("set member");
    assert_eq!(added.project_id, "p1");
    assert_eq!(added.user_id, "u2");
    assert_eq!(added.role, proto::ProjectMemberRole::Editor as i32);
    {
        let reqs = shared.set_member_requests.lock().unwrap();
        assert_eq!(reqs.len(), 1);
        assert_eq!(reqs[0].client_request_id, "req-1");
    }

    *shared.remove_status.lock().unwrap() = Some(Status::failed_precondition("last lead"));
    let err = api
        .execute_command(ProjectsCommand::RemoveProjectMember {
            project_id: "p1".into(),
            user_id: "u2".into(),
            client_request_id: "req-2".into(),
        })
        .await
        .expect_err("remove member error propagates");
    assert!(
        matches!(err.reason.as_str(), "failed_precondition" | "conflict"),
        "unexpected reason {}",
        err.reason
    );
    assert!(err.message.contains("last lead"));
    assert_eq!(shared.remove_member_requests.lock().unwrap().len(), 1);
    assert_eq!(
        shared.remove_member_requests.lock().unwrap()[0].client_request_id,
        "req-2"
    );

    *shared.remove_status.lock().unwrap() = None;
    let outcome = api
        .execute_command(ProjectsCommand::RemoveProjectMember {
            project_id: "p1".into(),
            user_id: "u2".into(),
            client_request_id: "req-3".into(),
        })
        .await
        .expect("remove member success");
    assert!(matches!(outcome, CommandOutcome::Unit));
    assert_eq!(shared.remove_member_requests.lock().unwrap().len(), 2);

    *shared.set_status.lock().unwrap() = Some(Status::already_exists("already member"));
    let err = api
        .set_project_member(proto::SetProjectMemberRequest {
            project_id: "p1".into(),
            user_id: "u2".into(),
            role: proto::ProjectMemberRole::Viewer as i32,
            client_request_id: "req-4".into(),
        })
        .await
        .expect_err("set member error propagates");
    assert!(!err.message.is_empty());
    server.abort();
}

#[tokio::test]
async fn list_project_members_empty_ok_is_distinct_from_error() {
    let shared = Arc::new(MockShared::default());
    let (api, server) = start_mock(shared.clone()).await;
    let resp = api
        .list_project_members("p1")
        .await
        .expect("empty members ok");
    assert!(resp.members.is_empty());

    *shared.members_status.lock().unwrap() = Some(Status::unavailable("backend down"));
    let err = api
        .list_project_members("p1")
        .await
        .expect_err("unavailable is not an empty member list");
    assert!(err.retryable, "unavailable should stay retryable");
    assert!(!err.message.is_empty());
    server.abort();
}
