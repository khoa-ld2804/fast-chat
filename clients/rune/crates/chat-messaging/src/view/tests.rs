use super::*;
use crate::state::{Action, ConnectionPhase, MessagingError};
use chat_core::proto;
use chat_ui::Palette;
use chat_ui::theme::ThemeMode;
use rune::{Cx, Env, Runtime};

struct TestHost {
    messaging: MessagingState,
}

impl MessagingHost for TestHost {
    fn messaging(&self) -> &MessagingState {
        &self.messaging
    }
    fn messaging_mut(&mut self) -> &mut MessagingState {
        &mut self.messaging
    }
}

fn test_view(state: &TestHost, cx: &mut Cx<TestHost>) -> El {
    let t = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, cx.system_dark());
    let compact = cx.window_size().0 < scale::COMPACT_BREAKPOINT;
    view(state, &t, compact)
}

fn ts(ms: i64) -> Option<prost_types::Timestamp> {
    Some(prost_types::Timestamp {
        seconds: ms / 1000,
        nanos: (ms % 1000 * 1_000_000) as i32,
    })
}

fn msg(id: &str, room: &str, seq: i64, sender: &str, text: &str) -> proto::Message {
    proto::Message {
        id: id.into(),
        room_id: room.into(),
        room_seq: seq,
        sender_id: sender.into(),
        kind: proto::MessageKind::Text as i32,
        text: text.into(),
        created_at: ts(seq * 1000),
        ..Default::default()
    }
}

fn help_for(rt: &Runtime<TestHost>, key: &str) -> Option<String> {
    rt.elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some(key))
        .and_then(|element| element.help)
}

fn seeded_host() -> TestHost {
    let mut m = MessagingState::new();
    m.store.set_me(proto::User {
        id: "u-me".into(),
        display_name: "Me".into(),
        handle: "me".into(),
        ..Default::default()
    });
    m.connection = ConnectionPhase::Online;
    m.dispatch(Action::WorkspacesLoaded {
        workspaces: vec![proto::Workspace {
            id: "ws1".into(),
            name: "Acme".into(),
            initials: "A".into(),
            ..Default::default()
        }],
        active_workspace_id: Some("ws1".into()),
    });
    let _ = m.take_effects();
    m.dispatch(Action::RoomsLoaded {
        workspace_id: Some("ws1".into()),
        rooms: vec![
            proto::Room {
                id: "r1".into(),
                kind: proto::RoomKind::Group as i32,
                name: "general".into(),
                topic: "Team chat".into(),
                owner_id: "u-me".into(),
                last_seq: 2,
                workspace_id: "ws1".into(),
                ..Default::default()
            },
            proto::Room {
                id: "r2".into(),
                kind: proto::RoomKind::Direct as i32,
                name: "".into(),
                owner_id: "u-me".into(),
                last_seq: 0,
                workspace_id: "ws1".into(),
                ..Default::default()
            },
        ],
        read_states: vec![proto::ReadState {
            room_id: "r1".into(),
            user_id: "u-me".into(),
            last_read_seq: 1,
            ..Default::default()
        }],
    });
    let _ = m.take_effects();
    m.dispatch(Action::SelectRoom {
        room_id: Some("r1".into()),
    });
    let _ = m.take_effects();
    let mut first = msg("m1", "r1", 1, "u-a", "Hello **team**");
    first.reactions = vec![proto::MessageReaction {
        emoji: "👍".into(),
        count: 2,
        mine: true,
    }];
    let mut second = msg("m2", "r1", 2, "u-me", "Pinned note");
    second.pinned = true;
    second.reply_to_message_id = "m1".into();
    m.dispatch(Action::HistoryLoaded {
        room_id: "r1".into(),
        messages: vec![first, second],
        has_more: true,
        initial: true,
    });
    let _ = m.take_effects();
    TestHost { messaging: m }
}

#[test]
fn desktop_view_renders_sidebar_transcript_composer_and_handles_click() {
    let host = seeded_host();
    let mut rt = Runtime::new(host, test_view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.find("messaging-root").is_some());
    assert!(rt.find("messaging-sidebar").is_some());
    assert!(rt.find("workspace-ws1").is_some());
    assert!(rt.find("room-row-r1").is_some());
    assert!(rt.find("room-row-r2").is_some());
    assert!(rt.find("chat-screen").is_some());
    assert!(rt.find("message-m1").is_some());
    assert!(rt.find("message-m2").is_some());
    assert!(rt.find("message-bubble-m1").is_some());
    assert!(rt.find("day-divider-m1").is_some());
    assert!(rt.find("pinned-bar").is_some());
    assert!(rt.find("reply-quote-m2").is_some());
    assert!(rt.find("composer-input").is_some());
    assert!(rt.find("send-button").is_some());
    assert!(rt.find("load-older").is_some());
    assert!(rt.find("room-leave").is_some());
    // Kit Tooltip::attach lands native Rune help on the icon-only controls.
    assert_eq!(
        help_for(&rt, "room-search").as_deref(),
        Some("Search messages ⌘K")
    );
    assert_eq!(help_for(&rt, "room-more").as_deref(), Some("More actions"));
    assert_eq!(
        help_for(&rt, "composer-attach").as_deref(),
        Some("Attach file")
    );
    assert_eq!(help_for(&rt, "composer-emoji").as_deref(), Some("Emoji"));

    // Clicking another room dispatches SelectRoom through the host trait.
    let (x, y) = rt.find("room-row-r2").unwrap();
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert_eq!(rt.state.messaging.selected_room_id.as_deref(), Some("r2"));
    assert!(rt.state.messaging.history("r2").loading_initial);
}

#[test]
fn compact_view_is_single_pane_and_back_returns_to_list() {
    let host = seeded_host();
    let mut rt = Runtime::new(host, test_view, (390.0, 844.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.find("chat-screen").is_some());
    assert!(rt.find("messaging-sidebar").is_none());
    assert!(rt.find("chat-back").is_some());
    assert_eq!(help_for(&rt, "chat-back").as_deref(), Some("Back to rooms"));
    assert_eq!(help_for(&rt, "room-more").as_deref(), Some("More actions"));
    let (x, y) = rt.find("chat-back").unwrap();
    rt.pointer_down(x, y);
    rt.pointer_up(x, y);
    rt.frame(1.0 / 60.0);
    assert!(rt.find("messaging-sidebar").is_some());
    assert!(rt.find("chat-screen").is_none());
    assert!(rt.find("room-row-r1").is_some());
}

#[test]
fn empty_loading_error_reconnect_and_upload_states_render() {
    let mut host = seeded_host();
    // Reconnect banner + error + notice.
    host.messaging.connection = ConnectionPhase::Reconnecting;
    host.messaging.last_error = Some(MessagingError::new(
        "unavailable",
        "Storage unavailable",
        true,
    ));
    let mut rt = Runtime::new(host, test_view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.find("reconnect-banner").is_some());
    assert!(rt.find("chat-error").is_some());

    // Upload chip states (uploading with progress + failed retryable).
    rt.update(|s, tx| {
        s.messaging.last_error = None;
        s.messaging.connection = ConnectionPhase::Online;
        s.messaging.now_ms = 1000;
        s.messaging.uploads.push(
            crate::upload::UploadItem::new(
                "u1",
                "r1",
                "/tmp/a.png",
                "a.png",
                Some("image/png"),
                100,
            )
            .unwrap(),
        );
        let item = s.messaging.uploads.last_mut().unwrap();
        item.start();
        item.set_presigned(
            "att1",
            "http://127.0.0.1:59000/x",
            "PUT",
            std::collections::BTreeMap::new(),
            0,
        );
        item.set_progress(50);
        tx.instant();
    });
    rt.frame(0.0);
    assert!(rt.find("attachment-chip-u1").is_some());
    assert!(rt.find("upload-cancel-u1").is_some());

    // Failed upload shows Retry.
    rt.update(|s, tx| {
        let item = s.messaging.uploads.first_mut().unwrap();
        item.fail("upload_http_503", "unavailable", true);
        tx.instant();
    });
    rt.frame(0.0);
    assert!(rt.find("upload-retry-u1").is_some());

    // Empty rooms + loading state.
    rt.update(|s, tx| {
        s.messaging.uploads.clear();
        s.messaging.dispatch(Action::RoomsLoaded {
            workspace_id: Some("ws1".into()),
            rooms: vec![],
            read_states: vec![],
        });
        tx.instant();
    });
    rt.frame(0.0);
    assert!(rt.find("rooms-empty").is_some());
    assert!(rt.find("chat-empty").is_some());
}

#[test]
fn kit_typing_indicator_toast_and_presence_render_in_chat() {
    let mut host = seeded_host();
    host.messaging.dispatch(Action::RealtimeEvent(
        chat_core::realtime::RealtimeEvent::Typing(proto::TypingEvent {
            room_id: "r1".into(),
            user_id: "u-a".into(),
            typing: true,
            sent_at_ms: 900,
        }),
    ));
    host.messaging.notice = Some("Invite link copied".into());
    host.messaging.last_error = None;
    host.messaging.connection = ConnectionPhase::Reconnecting;
    let mut rt = Runtime::new(host, test_view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.find("typing-indicator").is_some());
    assert!(rt.find("messaging-notice").is_some());
    assert!(rt.find("notice-dismiss").is_some());
    assert!(rt.find("reconnect-banner").is_some());
}

#[test]
fn kit_skeletons_and_attachment_card_render_in_loading_and_attachment_states() {
    // Selected room without history shows skeleton rows while loading.
    let mut host = seeded_host();
    host.messaging.dispatch(Action::SelectRoom {
        room_id: Some("r2".into()),
    });
    let _ = host.messaging.take_effects();
    let mut rt = Runtime::new(host, test_view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.find("history-loading").is_some());
    assert!(rt.find("message-list").is_some());

    // Brand-new store with no rooms loaded shows sidebar skeleton rows.
    let host = TestHost {
        messaging: MessagingState::new(),
    };
    let mut rt = Runtime::new(host, test_view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.find("rooms-status").is_some());
    assert!(rt.find("rooms-empty").is_none());

    // Sent attachment renders the kit AttachmentCard with refresh action.
    let mut host = seeded_host();
    let mut with_file = msg("m-att", "r1", 2, "u-a", "See attached brief");
    with_file.attachments.push(proto::Attachment {
        id: "att1".into(),
        filename: "brief.pdf".into(),
        size: 2048,
        content_type: "application/pdf".into(),
        ..proto::Attachment::default()
    });
    host.messaging.store.set_history("r1", vec![with_file]);
    let mut rt = Runtime::new(host, test_view, (1280.0, 800.0), Env::new(true, 1.0));
    rt.frame(0.0);
    assert!(rt.find("attachment-att1").is_some());
    assert!(rt.find("refresh-attachment-att1").is_some());
}
