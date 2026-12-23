//! Demo scenes, screen entry points and deterministic seed helpers.

use super::*;

/// Scene helper: jump to a shell screen with demo data.
pub fn scene(screen: Screen) -> impl FnOnce(&mut AppState) {
    move |state| {
        state.screen = screen;
    }
}

/// Realtime smoke helper: fetch a token grant and open one short-lived
/// WebSocket connection against the configured core.
pub fn smoke_realtime(
    config: &AppConfig,
    token: Option<&str>,
    user_id: Option<&str>,
    timeout: Duration,
) -> Result<String, String> {
    let rt = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|e| format!("runtime: {e}"))?;
    rt.block_on(async {
        let rpc = ChatRpc::connect(config).await.map_err(|e| e.to_string())?;
        rpc.set_token(token.map(str::to_owned));
        let grant = tokio::time::timeout(
            timeout,
            chat_core::realtime::fetch_realtime_grant(&rpc, &[], &[]),
        )
        .await
        .map_err(|_| "grant timeout".to_string())?
        .map_err(|e| e.to_string())?;
        let channels = chat_core::realtime::RealtimeChannels::new(
            user_id,
            Vec::<String>::new(),
            Vec::<String>::new(),
        );
        let grant_for_fetch = grant.clone();
        let (handle, mut rx) =
            chat_core::realtime::spawn_realtime(config.realtime.clone(), channels, move |_, _| {
                let grant = grant_for_fetch.clone();
                Box::pin(async move { Ok(grant.clone()) })
            });
        let deadline = tokio::time::Instant::now() + timeout;
        loop {
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            if remaining.is_zero() {
                handle.close();
                return Err("realtime smoke timed out".into());
            }
            match tokio::time::timeout(remaining, rx.recv()).await {
                Ok(Some(RealtimeUpdate::Status(RealtimeStatus::Connected))) => {
                    handle.close();
                    return Ok(format!("connected; token {} bytes", grant.token.len()));
                }
                Ok(Some(RealtimeUpdate::Error(err))) => {
                    handle.close();
                    return Err(err.to_string());
                }
                Ok(Some(_)) => continue,
                _ => {
                    handle.close();
                    return Err("realtime channel closed".into());
                }
            }
        }
    })
}

pub(super) fn demo_requested() -> bool {
    std::env::var("FASTCHAT_DEMO")
        .map(|v| matches!(v.to_ascii_lowercase().as_str(), "1" | "true" | "yes"))
        .unwrap_or(false)
        || std::env::var("FASTCHAT_MODE")
            .map(|v| v.eq_ignore_ascii_case("demo"))
            .unwrap_or(false)
}

pub(super) fn room(
    id: &str,
    kind: proto::RoomKind,
    name: &str,
    topic: &str,
    last_seq: i64,
    owner: &str,
) -> proto::Room {
    proto::Room {
        id: id.into(),
        kind: kind as i32,
        name: name.into(),
        topic: topic.into(),
        owner_id: owner.into(),
        last_seq,
        workspace_id: "ws-design".into(),
        ..Default::default()
    }
}

pub(super) fn demo_message(
    id: &str,
    room_id: &str,
    seq: i64,
    sender_id: &str,
    body: &str,
    at_ms: i64,
) -> proto::Message {
    proto::Message {
        id: id.into(),
        room_id: room_id.into(),
        room_seq: seq,
        sender_id: sender_id.into(),
        kind: proto::MessageKind::Text as i32,
        text: body.into(),
        created_at: Some(prost_types::Timestamp {
            seconds: at_ms / 1000,
            nanos: 0,
        }),
        ..Default::default()
    }
}

pub(super) fn seed_forum(forum: &mut ForumState) {
    forum.loaded = true;
    forum.viewer_id = "u-alex".into();
    forum.viewer_name = "Alex Kim".into();
    forum.now_ms = 1_700_000_200_000;
    forum.posts = vec![
        chat_forum_docs::ForumPost {
            id: "post-design-system".into(),
            room_id: forum.room_id.clone(),
            room_seq: 5,
            author_id: "u-maya".into(),
            client_post_id: "demo-post-1".into(),
            title: "How should nested replies feel in a 390px channel?".into(),
            body_markdown: "We are prototyping a forum channel for longer threads. Tags, reactions and replies should stay readable on a phone.\n\n- Keep actions under the content\n- Cap visual indent at 4 levels".into(),
            score: 184,
            upvotes: 181,
            downvotes: 3,
            my_vote: chat_forum_docs::ForumVoteValue::None,
            comment_count: 4,
            pinned: true,
            tags: vec!["design".into(), "mobile".into(), "forum".into()],
            created_at: Some(prost_types::Timestamp { seconds: 1_700_000_000, nanos: 0 }),
            edited_at: None,
            deleted_at: None,
            reactions: Vec::new(),
        },
        chat_forum_docs::ForumPost {
            id: "post-tokens".into(),
            room_id: forum.room_id.clone(),
            room_seq: 4,
            author_id: "u-sofia".into(),
            client_post_id: "demo-post-2".into(),
            title: "Palette QA notes before the release cut".into(),
            body_markdown: "Checked contrast for Discord, Slack, Linear, Mono and Notebook in both light and dark surfaces.".into(),
            score: 42,
            upvotes: 42,
            downvotes: 0,
            my_vote: chat_forum_docs::ForumVoteValue::None,
            comment_count: 2,
            pinned: false,
            tags: vec!["showcase".into(), "tokens".into()],
            created_at: Some(prost_types::Timestamp { seconds: 1_699_990_000, nanos: 0 }),
            edited_at: None,
            deleted_at: None,
            reactions: Vec::new(),
        },
    ];
    let comment =
        |id: &str, parent: Option<&str>, depth: u32, author: &str, body: &str, score: i64| {
            chat_forum_docs::ForumComment {
                id: id.into(),
                room_id: forum.room_id.clone(),
                post_id: "post-design-system".into(),
                room_seq: 5,
                author_id: author.into(),
                client_comment_id: id.into(),
                parent_id: parent.map(str::to_owned),
                depth,
                body_markdown: body.into(),
                score,
                upvotes: score.max(0) as u32,
                downvotes: 0,
                my_vote: chat_forum_docs::ForumVoteValue::None,
                reply_count: 1,
                reactions: Vec::new(),
                created_at: Some(prost_types::Timestamp {
                    seconds: 1_700_000_050,
                    nanos: 0,
                }),
                edited_at: None,
                deleted_at: None,
            }
        };
    let mut thread = chat_forum_docs::forum::types::ForumCommentThread::empty();
    for c in [
        comment(
            "c1",
            None,
            0,
            "u-sofia",
            "Keep actions under the content and cap the visual indent at four levels.",
            11,
        ),
        comment(
            "c2",
            Some("c1"),
            1,
            "u-maya",
            "Agreed, and pin the accepted answer quietly inside the thread.",
            4,
        ),
        comment(
            "c3",
            None,
            0,
            "u-jonas",
            "Replies stay in place when a comment is deleted.",
            2,
        ),
    ] {
        thread.by_id.insert(c.id.clone(), c);
    }
    thread.root_ids = vec!["c1".into(), "c3".into()];
    thread
        .children_by_parent_id
        .insert("c1".into(), vec!["c2".into()]);
    forum
        .comments_by_post
        .insert("post-design-system".into(), thread);
}

pub(super) fn seed_document(workspace: &mut DocumentWorkspace) {
    let mut doc = DocumentState::new("r-doc");
    doc.loaded = true;
    doc.title = "Design notes".into();
    doc.body_markdown = "# Native design notes\n\nTokens mirror `palettes.css`.\n\nTypography uses Bricolage Grotesque for display and Geist for UI.\n\nMetadata uses Geist Mono.\n\n- Five palettes × light/dark\n- Desktop rail + sidebar shell\n- Mobile single-pane navigation\n".into();
    doc.draft_title = doc.title.clone();
    doc.draft_body_markdown = doc.body_markdown.clone();
    doc.revision = 3;
    doc.updated_at_label = Some("2h ago".into());
    workspace.document = doc;
}

pub(super) fn seed_projects(projects: &mut ProjectsState) {
    let project = proto::Project {
        id: "proj-native".into(),
        workspace_id: "ws-design".into(),
        key: "NAT".into(),
        name: "Native Rune client".into(),
        description_markdown: "Fast Chat desktop and mobile client in Rust.".into(),
        visibility: proto::ProjectVisibility::Workspace as i32,
        status: proto::ProjectStatus::Active as i32,
        lead_id: "u-alex".into(),
        version: 3,
        open_task_count: 2,
        member_count: 4,
        ..Default::default()
    };
    projects.apply_action(ProjectsAction::ApplyProjects(vec![project]));
    let view = proto::ProjectView {
        project: Some(proto::Project {
            id: "proj-native".into(),
            workspace_id: "ws-design".into(),
            key: "NAT".into(),
            name: "Native Rune client".into(),
            description_markdown: "Fast Chat desktop and mobile client in Rust.".into(),
            ..Default::default()
        }),
        sections: vec![
            proto::ProjectSection {
                id: "sec-todo".into(),
                project_id: "proj-native".into(),
                name: "To do".into(),
                kind: proto::SectionKind::Todo as i32,
                rank: "a0".into(),
                version: 1,
                ..Default::default()
            },
            proto::ProjectSection {
                id: "sec-progress".into(),
                project_id: "proj-native".into(),
                name: "In progress".into(),
                kind: proto::SectionKind::InProgress as i32,
                rank: "b0".into(),
                version: 1,
                ..Default::default()
            },
            proto::ProjectSection {
                id: "sec-done".into(),
                project_id: "proj-native".into(),
                name: "Done".into(),
                kind: proto::SectionKind::Done as i32,
                rank: "c0".into(),
                version: 1,
                ..Default::default()
            },
        ],
        ..Default::default()
    };
    let tasks = vec![
        proto::Task {
            id: "task-shell".into(),
            project_id: "proj-native".into(),
            project_key: "NAT".into(),
            number: 12,
            task_ref: "NAT-12".into(),
            section_id: "sec-todo".into(),
            rank: "a0".into(),
            title: "Polish workspace shell chrome".into(),
            description_markdown: "Rail, sidebar, header and composer spacing.".into(),
            priority: proto::TaskPriority::High as i32,
            ..Default::default()
        },
        proto::Task {
            id: "task-notebook".into(),
            project_id: "proj-native".into(),
            project_key: "NAT".into(),
            number: 13,
            task_ref: "NAT-13".into(),
            section_id: "sec-todo".into(),
            rank: "a1".into(),
            title: "Ship Notebook hand-drawn default".into(),
            description_markdown: "Caveat + Patrick Hand, dashed bubbles, dotted paper.".into(),
            priority: proto::TaskPriority::Medium as i32,
            ..Default::default()
        },
        proto::Task {
            id: "task-realtime".into(),
            project_id: "proj-native".into(),
            project_key: "NAT".into(),
            number: 14,
            task_ref: "NAT-14".into(),
            section_id: "sec-progress".into(),
            rank: "a0".into(),
            title: "Verify Centrifugo realtime flow".into(),
            description_markdown: "Binary Protobuf WebSocket with token refresh.".into(),
            priority: proto::TaskPriority::Urgent as i32,
            ..Default::default()
        },
    ];
    projects.apply_action(ProjectsAction::ApplyProjectView {
        view: Box::new(view),
        members: Vec::new(),
        tasks,
    });
}
