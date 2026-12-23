//! Live end-to-end probe against the running Go core + Centrifugo.
//!
//! Run with the stack from `deploy/compose.yaml` up:
//! `cargo test -p chat-rune --test live_core -- --ignored --nocapture`.
//! Defaults: core `http://127.0.0.1:58080`, Centrifugo
//! `ws://127.0.0.1:58000/connection/websocket` (override with
//! `FASTCHAT_LIVE_CORE_URL` / `CHAT_CORE_URL`).

use std::time::Duration;

use chat_core::rpc::ChatRpc;
use chat_core::store::PendingSend;
use chat_core::{AppConfig, proto};
use chat_forum_docs::{
    DocumentController, DocumentRpc, ForumController, ForumPostDraft, ForumRpc, ForumState,
};
use chat_messaging::backend::MessagingBackend;
use chat_projects::ProjectApi;
use chat_search::SearchRpc;
use chat_search::query::SearchRequest;

fn config() -> AppConfig {
    let mut cfg = AppConfig::from_env();
    if let Ok(url) = std::env::var("FASTCHAT_LIVE_CORE_URL") {
        cfg.core_url = url;
    }
    cfg.normalized()
}

fn new_uuid() -> String {
    uuid::Uuid::new_v4().to_string()
}

fn live_id(prefix: &str) -> String {
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    format!("{prefix}{}", ms % 1_000_000_000_000)
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires live Go core + Centrifugo (deploy/compose.yaml) on :58080/:58000"]
async fn live_core_end_to_end() {
    let cfg = config();
    let rpc = ChatRpc::connect(&cfg).await.expect("connect live Go core");
    let has_search = !cfg.core_url.is_empty();

    // ---- 1. Auth: register new user -> Mailpit verify link -> login ----
    let unique = live_id("rune");
    let email = format!("{unique}@example.com");
    let password = "RuneLivePass!2026";
    let handle_tail = &unique[unique.len().saturating_sub(10)..];
    rpc.auth()
        .register_email(proto::RegisterEmailRequest {
            email: email.clone(),
            password: password.into(),
            handle: format!("u{handle_tail}"),
            display_name: "Rune Live Probe".into(),
        })
        .await
        .expect("RegisterEmail");
    // Development stack delivers verification mail to Mailpit (:58025).
    let mail = std::process::Command::new("curl")
        .args(["-sf", "http://127.0.0.1:58025/api/v1/messages"])
        .output()
        .expect("curl Mailpit list");
    let list: serde_json::Value = serde_json::from_slice(&mail.stdout).expect("mailpit json");
    let msg_id = list["messages"]
        .as_array()
        .and_then(|arr| {
            arr.iter().find_map(|m| {
                let to = m["To"].as_array()?;
                let hit = to
                    .iter()
                    .any(|t| t["Address"].as_str() == Some(email.as_str()));
                hit.then(|| m["ID"].as_str().unwrap_or("").to_owned())
            })
        })
        .expect("verification mail in Mailpit for new account");
    let detail = std::process::Command::new("curl")
        .args([
            "-sf",
            &format!("http://127.0.0.1:58025/api/v1/message/{msg_id}"),
        ])
        .output()
        .expect("curl Mailpit message");
    let detail_json: serde_json::Value =
        serde_json::from_slice(&detail.stdout).expect("mailpit detail json");
    let body_text = detail_json.to_string();
    let token_start = body_text.find("ctv1_").expect("verification token in mail");
    let verify_token: String = body_text[token_start..]
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
        .collect();
    rpc.auth()
        .verify_email(proto::VerifyEmailRequest {
            token: verify_token,
        })
        .await
        .expect("VerifyEmail with mailed token");
    let login = rpc
        .auth()
        .login_email(proto::LoginEmailRequest {
            email: email.clone(),
            password: password.into(),
            device_id: "rune_live_probe".into(),
            device_name: "Rune live probe".into(),
        })
        .await
        .expect("login freshly verified account")
        .into_inner();
    let grant = match login.outcome {
        Some(proto::auth_result::Outcome::Session(grant)) => grant,
        Some(proto::auth_result::Outcome::Mfa(_)) => {
            panic!("fresh account unexpectedly requires MFA")
        }
        None => panic!("LoginEmail returned no outcome"),
    };
    let token = grant.token.clone();
    let user_id = grant
        .user
        .as_ref()
        .map(|u| u.id.clone())
        .unwrap_or_default();
    let session_id = grant.session_id.clone();
    assert!(
        token.starts_with("ct1_"),
        "opaque ct1_ bearer token expected"
    );
    rpc.set_token(Some(token.clone()));
    let me = rpc
        .session()
        .get_me(proto::GetMeRequest {})
        .await
        .expect("GetMe with live token")
        .into_inner();
    assert!(!me.id.is_empty());
    assert_eq!(me.id, user_id);
    let mfa = rpc
        .auth()
        .get_mfa_status(proto::GetMfaStatusRequest {})
        .await
        .expect("GetMfaStatus")
        .into_inner();
    let sessions = rpc
        .session()
        .list_sessions(proto::ListSessionsRequest {})
        .await
        .expect("ListSessions")
        .into_inner();
    println!(
        "auth: user={} sessions={} mfa_totp={}",
        me.id,
        sessions.sessions.len(),
        mfa.totp_enabled
    );

    // ---- 2. Workspaces + rooms + message send/history ----
    let messaging = MessagingBackend::new(rpc.clone(), cfg.clone());
    let created_ws = rpc
        .workspace()
        .create_workspace(proto::CreateWorkspaceRequest {
            name: "Rune Live Workspace".into(),
            initials: "RL".into(),
            tone: "accent".into(),
        })
        .await
        .expect("CreateWorkspace")
        .into_inner();
    assert!(created_ws.workspace.is_some());
    let (workspaces, active_ws) = messaging.list_workspaces().await.expect("ListWorkspaces");
    let workspace_id = active_ws
        .or_else(|| workspaces.first().map(|w| w.id.clone()))
        .expect("at least one workspace");
    let marker = live_id("rune live search marker ");
    let room = messaging
        .create_room(
            proto::RoomKind::Group,
            &live_id("rune-live-").to_ascii_lowercase(),
            "Rune live integration probe",
            &[],
            Some(&workspace_id),
            &me.id,
        )
        .await
        .expect("CreateRoom group");
    assert!(!room.id.is_empty());
    let pending = PendingSend {
        client_message_id: new_uuid(),
        room_id: room.id.clone(),
        text: marker.clone(),
        reply_to_message_id: String::new(),
        attachment_ids: Vec::new(),
        attempts: 0,
        last_error: None,
    };
    let sent = messaging
        .send_message(&pending, proto::MessageKind::Text)
        .await
        .expect("SendMessage");
    assert_eq!(sent.text, marker);
    let page = messaging
        .history(&room.id, 0, 0, 50)
        .await
        .expect("GetHistory after send");
    assert!(
        page.messages.iter().any(|m| m.text == marker),
        "sent message must round-trip through GetHistory"
    );
    println!(
        "messaging: room={} msg={} history={}",
        room.id,
        sent.id,
        page.messages.len()
    );

    // ---- 3. Preferences (SessionService.Get/UpdatePreferences) ----
    let mut settings = chat_settings::SettingsController::in_memory().with_rpc(rpc.clone());
    settings.load_profile().await.expect("load GetMe profile");
    settings
        .load_workspaces()
        .await
        .expect("load workspaces for settings");
    settings.load_preferences().await.expect("GetPreferences");
    settings
        .dispatch(chat_settings::Action::SetPalette(
            chat_settings::PaletteId::Linear,
        ))
        .expect("set palette locally");
    let saved = settings
        .save_preferences()
        .await
        .expect("UpdatePreferences");
    assert!(saved.version >= 1);
    assert!(saved.appearance.is_some());
    println!("preferences: version={}", saved.version);

    // ---- 4. Forum feed + post + comment + vote ----
    let forum_room = messaging
        .create_room(
            proto::RoomKind::Forum,
            &live_id("rune-forum-").to_ascii_lowercase(),
            "Rune live forum probe",
            &[],
            Some(&workspace_id),
            &me.id,
        )
        .await
        .expect("CreateRoom forum");
    let mut forum = ForumController::new(
        ForumRpc::new(rpc.clone()),
        ForumState::new(forum_room.id.clone()),
    );
    forum
        .load_posts(true)
        .await
        .expect("ListForumPosts empty feed");
    let post = forum
        .create_post(ForumPostDraft {
            client_post_id: chat_forum_docs::new_client_id(
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis() as i64,
                1,
            ),
            title: "Rune live forum post".into(),
            body_markdown: "Posted by the native integration probe.".into(),
            tags: vec![],
        })
        .await
        .expect("CreateForumPost");
    assert!(!post.id.is_empty());
    let comment = forum
        .create_comment(&post.id, None, "Rune live reply body.")
        .await
        .expect("CreateForumComment");
    assert!(!comment.id.is_empty());
    forum
        .vote(
            chat_forum_docs::ForumTargetType::Post,
            &post.id,
            &post.id,
            chat_forum_docs::ForumVoteValue::Up,
        )
        .await
        .expect("SetForumVote");
    forum
        .load_posts(true)
        .await
        .expect("ListForumPosts after create");
    assert!(forum.state.posts.iter().any(|p| p.id == post.id));
    println!(
        "forum: room={} post={} comment={}",
        forum_room.id, post.id, comment.id
    );

    // ---- 5. Documents room + Get/UpdateDocument ----
    let doc_room = messaging
        .create_room(
            proto::RoomKind::Document,
            &live_id("rune-doc-").to_ascii_lowercase(),
            "Rune live document probe",
            &[],
            Some(&workspace_id),
            &me.id,
        )
        .await
        .expect("CreateRoom document");
    let mut docs = DocumentController::new(DocumentRpc::new(rpc.clone()), doc_room.id.clone());
    docs.load().await.expect("GetDocument");
    let title = live_id("Rune live doc ");
    // Drive the document state through its public edit actions, then save.
    docs.state
        .dispatch(chat_forum_docs::DocumentAction::SetMode(
            chat_forum_docs::DocumentMode::Edit,
        ));
    docs.state
        .dispatch(chat_forum_docs::DocumentAction::TitleChanged(title.clone()));
    docs.state
        .dispatch(chat_forum_docs::DocumentAction::BodyChanged(
            "# Rune live probe\n\nWritten from `chat-forum-docs`.".into(),
        ));
    docs.save().await.expect("UpdateDocument");
    let loaded = DocumentRpc::new(rpc.clone())
        .get_document(&doc_room.id)
        .await
        .expect("GetDocument after save");
    assert_eq!(loaded.title, title);
    assert!(loaded.revision >= 1);
    println!(
        "document: room={} title={} rev={}",
        doc_room.id, loaded.title, loaded.revision
    );

    // ---- 6. Projects: create project, task, list tasks ----
    let api = ProjectApi::new(rpc.clone());
    let project_name = format!("Rune live {}", &unique[unique.len().saturating_sub(6)..]);
    let project = api
        .create_project(proto::CreateProjectRequest {
            client_request_id: new_uuid(),
            workspace_id: workspace_id.clone(),
            name: project_name,
            key: format!("R{}", &unique[unique.len().saturating_sub(4)..]),
            description_markdown: "Native Rune live probe project.".into(),
            visibility: proto::ProjectVisibility::Workspace as i32,
        })
        .await
        .expect("CreateProject");
    let task = api
        .create_task(proto::CreateTaskRequest {
            client_request_id: new_uuid(),
            client_task_id: new_uuid(),
            project_id: project.id.clone(),
            title: "Verify native wiring".into(),
            description_markdown: "Created by live_core.rs.".into(),
            ..Default::default()
        })
        .await
        .expect("CreateTask");
    let tasks = api
        .list_tasks(proto::ListTasksRequest {
            project_id: project.id.clone(),
            limit: 50,
            ..Default::default()
        })
        .await
        .expect("ListTasks");
    assert!(tasks.tasks.iter().any(|t| t.id == task.id));
    let view = api
        .get_project(project.id.clone())
        .await
        .expect("GetProject");
    assert!(view.project.is_some());
    println!(
        "projects: project={} task={} tasks={}",
        project.id,
        task.id,
        tasks.tasks.len()
    );

    // ---- 7. SearchMessages (ParadeDB/BM25) ----
    if has_search {
        let search = SearchRpc::new(rpc.clone());
        let query = marker.trim().to_owned();
        let mut hits = 0;
        for _ in 0..25 {
            match search
                .search_messages(&SearchRequest {
                    query: query.clone(),
                    limit: 25,
                    ..Default::default()
                })
                .await
            {
                Ok(page) => {
                    hits = page.hits.len();
                    if hits > 0 {
                        break;
                    }
                }
                Err(err) => println!("search attempt error (will retry): {err}"),
            }
            tokio::time::sleep(Duration::from_millis(200)).await;
        }
        assert!(
            hits > 0,
            "live SearchMessages did not index marker within 5s"
        );
        println!("search: query={query:?} hits={hits}");
    }

    // ---- 8. Realtime: token grant + Centrifugo WebSocket connect ----
    let cfg_for_realtime = cfg.clone();
    let token_for_realtime = token.clone();
    let user_for_realtime = user_id.clone();
    let smoke = tokio::task::spawn_blocking(move || {
        chat_rune::app::smoke_realtime(
            &cfg_for_realtime,
            Some(&token_for_realtime),
            Some(&user_for_realtime),
            Duration::from_secs(8),
        )
    })
    .await
    .expect("join realtime smoke");
    match smoke {
        Ok(detail) => println!("realtime: {detail}"),
        Err(err) => panic!("live realtime WebSocket smoke failed: {err}"),
    }

    // ---- cleanup: revoke our test session ----
    let _ = rpc
        .session()
        .revoke_session(proto::RevokeSessionRequest { session_id })
        .await;
    println!("live core: ALL CHECKS PASSED");
}
