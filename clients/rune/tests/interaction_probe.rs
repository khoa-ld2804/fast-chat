//! Live interaction latency probe against the seeded local stack.
//!
//! Run:
//! `XDG_DATA_HOME=/tmp/opencode/boot-bench/xdg FASTCHAT_SECRET_FILE=1 \
//!  cargo test -p chat-rune --test interaction_probe --offline -- --ignored --nocapture`
//!
//! Drives the real `AppState` live app (no-op waker; poll pumped manually like
//! Rune's frame loop) through boot + send/edit/search/room switch/forum post.
//! Fails on slow operations, slow poll passes, or missing realtime/fixtures.

use std::sync::Arc;
use std::time::{Duration, Instant};

use chat_forum_docs::ForumAction;
use chat_messaging::Action as MsgAction;
use chat_rune::AppState;
use chat_search::SearchAction;
use rune::Tx;

fn pump_until(state: &mut AppState, timeout: Duration, mut ready: impl FnMut(&AppState) -> bool) -> Option<Duration> {
    let start = Instant::now();
    let mut tx = Tx::default();
    loop {
        state.poll(&mut tx);
        if ready(state) {
            return Some(start.elapsed());
        }
        if start.elapsed() > timeout {
            return None;
        }
        std::thread::sleep(Duration::from_millis(1));
    }
}

fn p95(samples: &mut [f64]) -> f64 {
    samples.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let idx = ((samples.len() as f64 * 0.95).ceil() as usize).saturating_sub(1);
    samples[idx]
}

#[test]
#[ignore = "requires live Go core + Centrifugo + seeded boot_fixture"]
fn live_interaction_latency_probe() {
    let mut state = AppState::init();
    let waker: rune::Waker = Arc::new(|| {});
    state.set_waker(waker);
    state.on_setup();

    let boot = pump_until(&mut state, Duration::from_secs(3), |s| s.boot_ready())
        .unwrap_or_else(|| panic!("boot never became ready: {}", state.boot_report()));
    println!("boot ready in {:.1}ms", boot.as_secs_f64() * 1000.0);
    assert!(boot < Duration::from_millis(1000), "boot over budget: {boot:?}");
    assert!(state.auth.state().is_authenticated(), "auth not restored");
    let room_id = state
        .selected_room_id
        .clone()
        .expect("active room selected at boot");

    let mut samples = Vec::new();
    let mut record = |name: &str, elapsed: Duration, slo_ms: f64| {
        let ms = elapsed.as_secs_f64() * 1000.0;
        println!("{name}: {ms:.1}ms (slo {slo_ms:.0}ms)");
        assert!(ms <= slo_ms, "{name} took {ms:.1}ms > {slo_ms:.0}ms");
        samples.push(ms);
    };

    // --- Send message x2 ---
    for i in 0..2 {
        let marker = format!("interaction probe send {i} {}", std::process::id());
        state
            .messaging
            .dispatch(MsgAction::SendMessage { text: marker.clone() });
        let elapsed = pump_until(&mut state, Duration::from_secs(2), |s| {
            s.messaging
                .store
                .messages(&room_id)
                .iter()
                .any(|m| m.text == marker && s.messaging.pending_effects_snapshot().is_empty())
        })
        .expect("sent message acked");
        record(&format!("send[{i}]"), elapsed, 300.0);
        // Let any follow-up effects (realtime/mark-read) settle.
        pump_until(&mut state, Duration::from_millis(500), |s| s.messaging_idle());
    }

    // --- Edit own message x2 ---
    for i in 0..2 {
        let msg_id = state
            .messaging
            .store
            .messages(&room_id)
            .iter()
            .rev()
            .find(|m| m.sender_id == state.messaging.me_id() && !m.text.is_empty())
            .map(|m| m.id.clone())
            .expect("own message in active room");
        let edited = format!("interaction probe edited {i} {}", std::process::id());
        state
            .messaging
            .dispatch(MsgAction::StartEdit { message_id: msg_id.clone() });
        state
            .messaging
            .dispatch(MsgAction::SubmitEdit { text: edited.clone() });
        let elapsed = pump_until(&mut state, Duration::from_secs(2), |s| {
            s.messaging
                .store
                .message(&room_id, &msg_id)
                .is_some_and(|m| m.text == edited)
        })
        .expect("edit acked");
        record(&format!("edit[{i}]"), elapsed, 300.0);
    }

    // --- Search x3 ---
    for (i, query) in ["launch budget marker", "seeded document", "probe"]
        .into_iter()
        .enumerate()
    {
        if i == 0 {
            state.search.dispatch(SearchAction::Open);
        }
        state.search.dispatch(SearchAction::SetQuery(query.into()));
        let elapsed = pump_until(&mut state, Duration::from_secs(2), |s| {
            !s.search.is_loading() && (!s.search.results().is_empty() || s.search.took_ms().is_some())
        })
        .expect("search results ready");
        record(&format!("search[{i}]"), elapsed, 500.0);
    }
    state.search.dispatch(SearchAction::Close);

    // --- Room switch x2 (to another chat room, loaded async) ---
    let other_room = state
        .messaging
        .store
        .rooms()
        .into_iter()
        .find(|r| {
            r.id != room_id
                && r.kind != chat_core::proto::RoomKind::Forum as i32
                && r.kind != chat_core::proto::RoomKind::Document as i32
        })
        .map(|r| r.id.clone());
    if let Some(other) = other_room {
        for i in 0..2 {
            let target = if i == 0 { other.clone() } else { room_id.clone() };
            state.select_room(&target);
            let elapsed = pump_until(&mut state, Duration::from_secs(2), |s| {
                s.selected_room_id.as_deref() == Some(target.as_str())
                    && s.messaging.history(&target).initial_loaded
            })
            .expect("room history loaded");
            record(&format!("room_switch[{i}]"), elapsed, 300.0);
        }
    } else {
        panic!("fixture needs a second chat room for room switch probe");
    }

    // --- Forum post x2 ---
    for i in 0..2 {
        let title = format!("Interaction probe post {i} {}", std::process::id());
        state
            .forum_docs
            .forum
            .dispatch(ForumAction::NewPostTitle(title.clone()));
        state
            .forum_docs
            .forum
            .dispatch(ForumAction::NewPostBody("probe body".into()));
        state.forum_docs.forum.dispatch(ForumAction::SubmitNewPost);
        let elapsed = pump_until(&mut state, Duration::from_secs(3), |s| {
            s.forum_docs
                .forum
                .posts
                .iter()
                .any(|p| p.title == title)
                && s.forum_docs.forum.pending_posts.is_empty()
                && s.forum_idle()
        })
        .unwrap_or_else(|| {
            panic!(
                "forum post created: idle={} error={:?} pending_posts={} pending_effect={:?} loading={} titles={:?}",
                state.forum_idle(),
                state.forum_docs.forum.error,
                state.forum_docs.forum.pending_posts.len(),
                state.forum_docs.forum.pending_effect,
                state.forum_docs.forum.loading,
                state
                    .forum_docs
                    .forum
                    .posts
                    .iter()
                    .map(|p| p.title.clone())
                    .collect::<Vec<_>>()
            )
        });
        record(&format!("forum_post[{i}]"), elapsed, 500.0);
    }

    let max_poll = state.max_poll_ms();
    let p95_ms = p95(&mut samples);
    println!(
        "summary: max_poll_ms={max_poll:.2} p95_interaction_ms={p95_ms:.1} samples={samples:?}"
    );
    assert!(
        max_poll < 16.0,
        "poll pass blocked UI thread: {max_poll:.2}ms >= 16ms frame budget"
    );
    assert!(p95_ms < 250.0, "interaction p95 {p95_ms:.1}ms >= 250ms");
}
