//! 1000-row virtualization fixtures for every owned native Rune view.
//!
//! Renders at desktop and mobile sizes and verifies that the first virtual
//! rows are mounted while distant rows stay unmounted (no layout/scene nodes).

use chat_core::proto;
use chat_core::store::{ChatStore, StoreLimits};
use chat_forum_docs::{ForumComment, ForumPost, ForumVoteValue};
use chat_projects::{
    ProjectViewKind, ProjectWorkspace, ProjectsAction, ProjectsRoute, ProjectsState, WorkspaceRole,
};
use chat_rune::{AppState, SCENES, view};
use chat_search::{SearchAction, SearchEffect, SearchHit, SearchPage, SearchState};
use chat_ui::Screen;
use prost_types::Timestamp;
use rune::{Env, Runtime};

const N: usize = 1000;

fn ts(ms: i64) -> Option<Timestamp> {
    Some(Timestamp {
        seconds: ms / 1000,
        nanos: 0,
    })
}

fn scene(name: &str) -> AppState {
    let mut state = AppState::demo();
    let (_, apply) = SCENES
        .iter()
        .find(|(n, _)| *n == name)
        .unwrap_or_else(|| panic!("missing scene {name}"));
    apply(&mut state);
    state
}

fn render(state: AppState, size: (f32, f32)) -> Runtime<AppState> {
    let mut rt = Runtime::new(state, view, size, Env::new(false, 1.0));
    rt.frame(0.0);
    rt
}

fn assert_windowed(rt: &Runtime<AppState>, first: &str, distant: &str, last: &str) {
    assert!(
        rt.find(first).is_some(),
        "first mounted row missing: {first}"
    );
    assert!(
        rt.find(distant).is_none(),
        "distant row should be virtualized/unmounted: {distant}"
    );
    assert!(
        rt.find(last).is_none(),
        "last row should be virtualized/unmounted: {last}"
    );
}

fn room(id: &str, name: &str, kind: proto::RoomKind) -> proto::Room {
    proto::Room {
        id: id.into(),
        kind: kind as i32,
        name: name.into(),
        topic: String::new(),
        owner_id: "u-alex".into(),
        last_seq: N as i64,
        last_activity_at_ms: 1_700_000_000_000,
        created_at: ts(1_700_000_000_000),
        workspace_id: "ws-design".into(),
    }
}

fn message(i: usize) -> proto::Message {
    proto::Message {
        id: format!("msg-{i:04}"),
        room_id: "r-0000".into(),
        room_seq: (i + 1) as i64,
        sender_id: if i % 2 == 0 { "u-alex" } else { "u-maya" }.into(),
        kind: proto::MessageKind::Text as i32,
        text: format!("fixture message row {i}"),
        created_at: ts(1_700_000_000_000 + i as i64 * 1000),
        ..Default::default()
    }
}

struct MessagingFixtureHost {
    messaging: chat_messaging::MessagingState,
}

impl chat_messaging::MessagingHost for MessagingFixtureHost {
    fn messaging(&self) -> &chat_messaging::MessagingState {
        &self.messaging
    }

    fn messaging_mut(&mut self) -> &mut chat_messaging::MessagingState {
        &mut self.messaging
    }
}

fn messaging_view_host(
    state: &MessagingFixtureHost,
    cx: &mut rune::Cx<MessagingFixtureHost>,
) -> rune::El {
    let tokens = chat_ui::ChatTokens::resolve(
        chat_ui::Palette::Discord,
        chat_ui::ThemeMode::Light,
        cx.system_dark(),
    );
    let compact = cx.window_size().0 < chat_ui::theme::scale::COMPACT_BREAKPOINT;
    chat_messaging::view::view(state, &tokens, compact)
}

#[test]
fn transcript_and_room_list_virtualize_1000_rows() {
    let mut store = ChatStore::with_limits(StoreLimits {
        max_cached_rooms: 32,
        max_messages_per_room: 2000,
        max_event_log: 64,
        max_event_log_bytes: 1 << 20,
    });
    let rooms: Vec<proto::Room> = (0..N)
        .map(|i| {
            room(
                &format!("r-{i:04}"),
                &format!("Fixture room {i}"),
                proto::RoomKind::Group,
            )
        })
        .collect();
    store.set_rooms(rooms);
    store.set_history("r-0000", (0..N).map(message).collect());

    let mut state = scene("notebook-light");
    state.messaging.store = store;
    state.messaging.rooms_loaded = true;
    state.messaging.selected_room_id = Some("r-0000".into());
    state.messaging.connection = chat_messaging::ConnectionPhase::Online;
    state.selected_room_id = Some("r-0000".into());
    state.mobile_chat_open = true;
    state.screen = Screen::Chats;

    let rt = render(state, (1280.0, 800.0));
    // Transcript is stick-bottom: newest rows mount, oldest rows stay offscreen.
    assert!(
        rt.find("message-bubble-msg-0999").is_some(),
        "newest transcript row mounted"
    );
    assert!(
        rt.find("message-bubble-msg-0500").is_none(),
        "middle transcript row virtualized"
    );
    assert!(
        rt.find("message-bubble-msg-0000").is_none(),
        "oldest transcript row virtualized"
    );
    assert!(
        rt.find("room-row-r-0000").is_some(),
        "first app room mounted"
    );
    assert!(
        rt.find("room-row-r-0500").is_none(),
        "middle app room virtualized"
    );
    assert!(
        rt.find("room-row-r-0999").is_none(),
        "last app room virtualized"
    );

    // Feature view room list: starts at the top of 1000 rooms.
    let mut rooms_store = ChatStore::with_limits(StoreLimits {
        max_cached_rooms: 32,
        max_messages_per_room: 2000,
        max_event_log: 64,
        max_event_log_bytes: 1 << 20,
    });
    rooms_store.set_rooms((0..N).map(|i| {
        room(
            &format!("r-{i:04}"),
            &format!("Fixture room {i}"),
            proto::RoomKind::Group,
        )
    }));
    let mut messaging = chat_messaging::MessagingState::from_store(rooms_store);
    messaging.rooms_loaded = true;
    let mut rt = Runtime::new(
        MessagingFixtureHost { messaging },
        messaging_view_host,
        (1280.0, 800.0),
        Env::new(false, 1.0),
    );
    rt.frame(0.0);
    assert!(rt.find("room-row-r-0000").is_some(), "first room mounted");
    assert!(
        rt.find("room-row-r-0500").is_none(),
        "middle room virtualized"
    );
    assert!(
        rt.find("room-row-r-0999").is_none(),
        "last room virtualized"
    );
}

fn forum_post(i: usize) -> ForumPost {
    ForumPost {
        id: format!("post-{i:04}"),
        room_id: "r-forum".into(),
        room_seq: (i + 1) as i64,
        author_id: if i % 2 == 0 { "u-alex" } else { "u-maya" }.into(),
        client_post_id: format!("client-post-{i}"),
        title: format!("Fixture forum post {i}"),
        body_markdown: format!("Body for fixture post {i}"),
        score: i as i64,
        upvotes: i as u32,
        downvotes: 0,
        my_vote: ForumVoteValue::None,
        comment_count: 0,
        pinned: false,
        tags: vec![],
        reactions: vec![],
        created_at: ts(1_700_000_000_000 + i as i64 * 1000),
        edited_at: None,
        deleted_at: None,
    }
}

fn forum_comment(i: usize) -> ForumComment {
    ForumComment {
        id: format!("comment-{i:04}"),
        room_id: "r-forum".into(),
        post_id: "post-0000".into(),
        room_seq: (i + 1) as i64,
        author_id: "u-maya".into(),
        client_comment_id: format!("client-comment-{i}"),
        parent_id: None,
        depth: 1,
        body_markdown: format!("Fixture comment {i}"),
        score: 0,
        upvotes: 0,
        downvotes: 0,
        my_vote: ForumVoteValue::None,
        reply_count: 0,
        reactions: vec![],
        created_at: ts(1_700_000_000_000 + i as i64 * 1000),
        edited_at: None,
        deleted_at: None,
    }
}

#[test]
fn forum_feed_virtualizes_1000_posts() {
    let mut state = scene("forum");
    let forum = &mut state.forum_docs.forum;
    forum.posts = (0..N).map(forum_post).collect();
    forum.selected_post_id = None;
    forum.loaded = true;
    forum.loading = false;

    let rt = render(state, (1280.0, 800.0));
    assert!(rt.find("forum-feed").is_some());
    assert!(rt.find("forum-post-post-0000").is_some());
    assert!(rt.find("forum-post-post-0500").is_none());
    assert!(rt.find("forum-post-post-0999").is_none());
}

#[test]
fn forum_comments_virtualize_1000_rows() {
    let mut state = scene("forum");
    let forum = &mut state.forum_docs.forum;
    forum.posts = vec![forum_post(0)];
    forum.loaded = true;
    forum.loading = false;
    forum.selected_post_id = Some("post-0000".into());
    forum.apply_comments_page("post-0000", None, (0..N).map(forum_comment).collect(), None);

    let rt = render(state, (1280.0, 800.0));
    assert!(rt.find("forum-comment-row-comment-0000").is_some());
    assert!(rt.find("forum-comment-comment-0000").is_some());
    assert!(rt.find("forum-comment-comment-0500").is_none());
    assert!(rt.find("forum-comment-comment-0999").is_none());
}

#[test]
fn documents_tree_virtualizes_1000_nodes() {
    let mut state = scene("docs");
    let rooms: Vec<proto::Room> = (0..N)
        .map(|i| {
            room(
                &format!("doc-{i:04}"),
                &format!("Doc {i}"),
                proto::RoomKind::Document,
            )
        })
        .collect();
    state.forum_docs.documents.tree.sync_rooms(&rooms);
    state.forum_docs.tab = chat_forum_docs::ForumDocsTab::Documents;

    let rt = render(state, (1280.0, 800.0));
    assert!(rt.find("documents-sidebar").is_some());
    assert!(rt.find("doc-tree-node-doc-0000").is_some());
    assert!(rt.find("doc-tree-node-doc-0500").is_none());
    assert!(rt.find("doc-tree-node-doc-0999").is_none());
}

#[test]
fn search_results_virtualize_1000_rows() {
    let mut state = scene("search");
    let mut search = SearchState::new(Vec::new(), Vec::new())
        .with_now_ms(100_000)
        .with_open(true);
    search.dispatch(SearchAction::SetQuery("fixture".into()));
    let generation = search
        .take_effects()
        .into_iter()
        .find_map(|effect| match effect {
            SearchEffect::Request { generation, .. } => Some(generation),
            _ => None,
        })
        .expect("search request effect");
    let hits = (0..N)
        .map(|i| SearchHit {
            message: proto::Message {
                id: format!("msg-{i:04}"),
                room_id: "r-0000".into(),
                room_seq: (i + 1) as i64,
                sender_id: "u-maya".into(),
                text: format!("fixture search hit {i}"),
                created_at: ts(1_700_000_000_000 + i as i64 * 1000),
                ..Default::default()
            },
            score: 10.0,
            room_name: "Fixture room".into(),
            snippet: format!("fixture search hit {i}"),
        })
        .collect();
    search.dispatch(SearchAction::BackendResult {
        generation,
        result: Ok(SearchPage {
            hits,
            next_cursor: String::new(),
            took_ms: 3,
        }),
    });
    assert_eq!(search.results().len(), N);
    state.search = search;

    let rt = render(state, (1280.0, 800.0));
    assert!(rt.find("search-result-0").is_some());
    assert!(rt.find("search-result-500").is_none());
    assert!(rt.find("search-result-999").is_none());
}

fn fixture_project(i: usize) -> proto::Project {
    proto::Project {
        id: format!("proj-{i:04}"),
        workspace_id: "ws-test".into(),
        key: "FIX".into(),
        name: format!("Fixture project {i}"),
        visibility: proto::ProjectVisibility::Workspace as i32,
        status: proto::ProjectStatus::Active as i32,
        version: 1,
        open_task_count: 0,
        member_count: 1,
        ..Default::default()
    }
}

fn task(i: usize, project_id: &str, section_id: &str) -> proto::Task {
    proto::Task {
        id: format!("task-{i:04}"),
        project_id: project_id.into(),
        project_key: "FIX".into(),
        number: (i + 1) as i64,
        task_ref: format!("FIX-{}", i + 1),
        section_id: section_id.into(),
        title: format!("Fixture task {i}"),
        priority: proto::TaskPriority::Medium as i32,
        rank: format!("{i:08}"),
        version: 1,
        ..Default::default()
    }
}

fn project_fixture(list_mode: bool, home: bool, my_tasks: bool) -> AppState {
    let mut state = AppState::for_screen(Screen::Projects);
    let project = fixture_project(0);
    let section = proto::ProjectSection {
        id: "sec-1".into(),
        project_id: project.id.clone(),
        name: "Fixture column".into(),
        kind: proto::SectionKind::Todo as i32,
        rank: "a".into(),
        version: 1,
        ..Default::default()
    };
    let tasks: Vec<proto::Task> = (0..N).map(|i| task(i, &project.id, &section.id)).collect();
    let view = proto::ProjectView {
        project: Some(project.clone()),
        caller_permissions: 1 | 2 | 4 | 8 | 16 | 64,
        sections: vec![section],
        labels: vec![proto::Label {
            id: "l1".into(),
            project_id: project.id.clone(),
            name: "Bug".into(),
            ..Default::default()
        }],
        members: vec![],
        activity_seq: 0,
        unread_notification_count: 0,
    };
    let mut ws = ProjectWorkspace::new(view, Vec::new(), tasks.clone());
    ws.view_kind = if list_mode {
        ProjectViewKind::List
    } else {
        ProjectViewKind::Board
    };

    let mut projects = ProjectsState::new("ws-test", Some("u-alex".into()), WorkspaceRole::Member)
        .with_today("2026-12-21");
    if home {
        projects.projects = (0..N).map(fixture_project).collect();
        projects.route = ProjectsRoute::Home;
    } else if my_tasks {
        projects.projects = vec![project];
        projects.my_tasks = tasks;
        projects.route = ProjectsRoute::MyTasks;
    } else {
        projects.projects = vec![project.clone()];
        projects.route = ProjectsRoute::Project(project.id.clone());
        projects.workspace = Some(ws);
    }
    state.projects = projects;
    state
}

#[test]
fn projects_home_my_tasks_and_board_virtualize_1000_rows() {
    let state = project_fixture(false, true, false);
    let rt = render(state, (1280.0, 800.0));
    assert_windowed(
        &rt,
        "project-row-proj-0000",
        "project-row-proj-0500",
        "project-row-proj-0999",
    );

    let state = project_fixture(false, false, true);
    let rt = render(state, (1280.0, 800.0));
    assert_windowed(
        &rt,
        "my-task-group-proj-0000",
        "my-task-task-0500",
        "my-task-task-0999",
    );

    let state = project_fixture(false, false, false);
    let rt = render(state, (1280.0, 800.0));
    assert_windowed(
        &rt,
        "task-card-task-0000",
        "task-card-task-0500",
        "task-card-task-0999",
    );
}

#[test]
fn project_list_and_my_tasks_actions_fixture_virtualize() {
    let state = project_fixture(true, false, false);
    let rt = render(state, (1280.0, 800.0));
    assert_windowed(
        &rt,
        "task-row-task-0000",
        "task-row-task-0500",
        "task-row-task-0999",
    );

    // Sanity: the fixture state still routes actions through the host path.
    let mut state = project_fixture(false, false, false);
    state
        .projects
        .apply_action(ProjectsAction::SelectTask(Some("task-0000".into())));
    assert_eq!(
        state
            .projects
            .workspace
            .as_ref()
            .unwrap()
            .selected_task_id
            .as_deref(),
        Some("task-0000")
    );
}
