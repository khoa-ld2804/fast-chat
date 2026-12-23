//! Seeds a persistent live account + data and stores its session in the OS
//! keyring so `scripts/boot-bench.sh` measures a real warm live boot.
//!
//! Run with the local stack + Mailpit up:
//! `cargo test -p chat-rune --test boot_fixture -- --ignored --nocapture`

use std::process::Command;

use chat_core::store::PendingSend;
use chat_core::{AppConfig, ChatRpc, StoredSession, proto};
use chat_forum_docs::{
    DocumentAction, DocumentController, DocumentMode, DocumentRpc, ForumController,
    ForumPostDraft, ForumRpc, ForumState,
};
use chat_messaging::backend::MessagingBackend;
use chat_projects::ProjectApi;

fn new_uuid() -> String {
    uuid::Uuid::new_v4().to_string()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore = "requires live Go core + Centrifugo + Mailpit"]
async fn seed_live_boot_fixture() {
    let mut cfg = AppConfig::from_env();
    if let Ok(url) = std::env::var("FASTCHAT_LIVE_CORE_URL") {
        cfg.core_url = url;
    }
    cfg = cfg.normalized();
    let rpc = ChatRpc::connect(&cfg).await.expect("connect live Go core");
    let ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let unique = format!("boot{}", ms % 1_000_000_000_000);
    let email = format!("{unique}@example.com");
    let password = "RuneLivePass!2026";

    rpc.auth()
        .register_email(proto::RegisterEmailRequest {
            email: email.clone(),
            password: password.into(),
            handle: format!("u{}", &unique[unique.len().saturating_sub(10)..]),
            display_name: "Boot Bench".into(),
        })
        .await
        .expect("RegisterEmail");

    // Verify via Mailpit (host-forwarded on :58025 when the compose port is remapped).
    let mailpit = std::env::var("MAILPIT_URL").unwrap_or_else(|_| "http://127.0.0.1:58025".into());
    let mut verify_token = String::new();
    for _ in 0..30 {
        let out = Command::new("curl")
            .args(["-sf", &format!("{mailpit}/api/v1/messages")])
            .output()
            .expect("curl Mailpit list");
        let list: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_default();
        let msg_id = list["messages"].as_array().and_then(|arr| {
            arr.iter().find_map(|m| {
                let to = m["To"].as_array()?;
                let hit = to
                    .iter()
                    .any(|t| t["Address"].as_str() == Some(email.as_str()));
                hit.then(|| m["ID"].as_str().unwrap_or("").to_owned())
            })
        });
        if let Some(id) = msg_id {
            let detail = Command::new("curl")
                .args(["-sf", &format!("{mailpit}/api/v1/message/{id}")])
                .output()
                .expect("curl Mailpit message");
            let text = String::from_utf8_lossy(&detail.stdout).to_string();
            if let Some(start) = text.find("ctv1_") {
                verify_token = text[start..]
                    .chars()
                    .take_while(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
                    .collect();
                break;
            }
        }
        tokio::time::sleep(std::time::Duration::from_millis(100)).await;
    }
    assert!(!verify_token.is_empty(), "verification token in Mailpit");
    rpc.auth()
        .verify_email(proto::VerifyEmailRequest {
            token: verify_token,
        })
        .await
        .expect("VerifyEmail");
    let login = rpc
        .auth()
        .login_email(proto::LoginEmailRequest {
            email: email.clone(),
            password: password.into(),
            device_id: "boot_fixture".into(),
            device_name: "Boot fixture".into(),
        })
        .await
        .expect("LoginEmail")
        .into_inner();
    let grant = match login.outcome {
        Some(proto::auth_result::Outcome::Session(grant)) => grant,
        _ => panic!("expected session grant"),
    };
    let stored = StoredSession::from_grant(&grant).expect("stored session");
    let me = grant.user.clone().expect("grant user");

    // Persist into the same adapter the desktop app reads on boot when
    // `FASTCHAT_SECRET_FILE=1` (dev/bench opt-in used by boot-bench.sh).
    let json = serde_json::to_string(&stored).expect("serialize session");
    let store = chat_platform::FileSecretStore::new(
        chat_platform::FileSecretStore::default_location(),
    );
    chat_platform::SecretStore::set(&store, "session.v1", &json).expect("write session credential");
    let check = chat_platform::SecretStore::get(&store, "session.v1")
        .expect("read session credential");
    assert!(check.is_some(), "session credential readable");

    let token = grant.token.clone();
    rpc.set_token(Some(token));

    // Seed workspace + rooms + messages + forum + document + project/task.
    let messaging = MessagingBackend::new(rpc.clone(), cfg.clone());
    let created_ws = rpc
        .workspace()
        .create_workspace(proto::CreateWorkspaceRequest {
            name: format!("Boot WS {}", &unique[..8]),
            initials: "BW".into(),
            tone: "accent".into(),
        })
        .await
        .expect("CreateWorkspace")
        .into_inner();
    let workspace_id = created_ws
        .workspace
        .map(|w| w.id)
        .expect("created workspace");
    let room = messaging
        .create_room(
            proto::RoomKind::Group,
            &format!("boot-room-{unique}"),
            "Boot bench room",
            &[],
            Some(&workspace_id),
            &me.id,
        )
        .await
        .expect("CreateRoom group");
    for i in 0..6 {
        let pending = PendingSend {
            client_message_id: new_uuid(),
            room_id: room.id.clone(),
            text: format!("boot bench seed message {i} launch budget marker"),
            reply_to_message_id: String::new(),
            attachment_ids: Vec::new(),
            attempts: 0,
            last_error: None,
        };
        messaging
            .send_message(&pending, proto::MessageKind::Text)
            .await
            .expect("SendMessage");
    }
    let forum_room = messaging
        .create_room(
            proto::RoomKind::Forum,
            &format!("boot-forum-{unique}"),
            "Boot bench forum",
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
    forum.load_posts(true).await.expect("ListForumPosts");
    let post = forum
        .create_post(ForumPostDraft {
            client_post_id: chat_forum_docs::new_client_id(ms as i64, 1),
            title: "Boot bench forum post".into(),
            body_markdown: "Seeded thread for boot budget checks.".into(),
            tags: vec![],
        })
        .await
        .expect("CreateForumPost");
    forum
        .create_comment(&post.id, None, "Boot bench reply body.")
        .await
        .expect("CreateForumComment");
    let doc_room = messaging
        .create_room(
            proto::RoomKind::Document,
            &format!("boot-doc-{unique}"),
            "Boot bench document",
            &[],
            Some(&workspace_id),
            &me.id,
        )
        .await
        .expect("CreateRoom document");
    let mut docs = DocumentController::new(DocumentRpc::new(rpc.clone()), doc_room.id.clone());
    docs.load().await.expect("GetDocument");
    docs.state.dispatch(DocumentAction::SetMode(DocumentMode::Edit));
    docs.state
        .dispatch(DocumentAction::TitleChanged("Boot bench document".into()));
    docs.state
        .dispatch(DocumentAction::BodyChanged(
            "# Boot bench\n\nSeeded document body for startup budget.".into(),
        ));
    docs.save().await.expect("UpdateDocument");
    let api = ProjectApi::new(rpc.clone());
    let project = api
        .create_project(proto::CreateProjectRequest {
            client_request_id: new_uuid(),
            workspace_id: workspace_id.clone(),
            name: "Boot Bench Project".into(),
            key: format!("BB{}", &unique[unique.len() - 3..]),
            description_markdown: "Seeded project for boot budget checks.".into(),
            visibility: proto::ProjectVisibility::Workspace as i32,
        })
        .await
        .expect("CreateProject");
    let task = api
        .create_task(proto::CreateTaskRequest {
            client_request_id: new_uuid(),
            client_task_id: new_uuid(),
            project_id: project.id.clone(),
            title: "Boot bench task".into(),
            description_markdown: "Assigned for My Tasks.".into(),
            assignee_id: me.id.clone(),
            ..Default::default()
        })
        .await
        .expect("CreateTask");
    println!(
        "boot fixture seeded: user={} ws={} room={} forum_room={} doc_room={} project={} task={}",
        me.id, workspace_id, room.id, forum_room.id, doc_room.id, project.id, task.id
    );
}
