use super::helpers::*;

#[test]
fn reconnecting_phase_labels_and_drafts() {
    let mut state = ready_state("");
    state.dispatch(Action::SelectRoom {
        room_id: Some("r1".into()),
    });
    let _ = state.take_effects();
    state.composer = rune::TextEdit::new("draft text");
    state.dispatch(Action::SelectRoom {
        room_id: Some("r2".into()),
    });
    assert_eq!(
        state.drafts.get("r1").map(String::as_str),
        Some("draft text")
    );
    assert!(state.composer.text.is_empty());
    state.dispatch(Action::SelectRoom {
        room_id: Some("r1".into()),
    });
    assert_eq!(state.composer.text, "draft text");
    for phase in [
        ConnectionPhase::Offline,
        ConnectionPhase::ConnectingRpc,
        ConnectionPhase::OnlineNoRealtime,
        ConnectionPhase::Online,
        ConnectionPhase::Reconnecting,
    ] {
        assert!(!phase.label().is_empty());
    }
}
