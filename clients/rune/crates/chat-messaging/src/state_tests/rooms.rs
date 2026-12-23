use super::helpers::*;

#[test]
fn workspace_room_discovery_and_roles() {
    let mut state = ready_state("");
    assert_eq!(state.workspaces.len(), 1);
    assert_eq!(state.store.rooms().len(), 2);
    assert_eq!(
        state.room_members["r1"]["u-me"].role,
        proto::MemberRole::Owner as i32
    );
    assert!(state.can_manage_room(state.store.room("r1").unwrap(), "u-me"));
    // Unknown user defaults to member; selecting a workspace clears rooms and reloads.
    assert_eq!(
        state.role_for(state.store.room("r1").unwrap(), "u-other"),
        proto::MemberRole::Member
    );
    state.dispatch(Action::SelectWorkspace {
        workspace_id: Some("ws1".into()),
    });
    assert!(state.take_effects().is_empty(), "same workspace is a no-op");
    state.dispatch(Action::SelectRoom {
        room_id: Some("r2".into()),
    });
    let effects = state.take_effects();
    assert!(matches!(effects[0], Effect::LoadRoom { ref room_id } if room_id == "r2"));
    assert!(matches!(effects[1], Effect::GetPresence { ref room_id } if room_id == "r2"));
    assert!(matches!(
        effects[2],
        Effect::MarkRead { ref room_id, up_to_seq: 2 } if room_id == "r2"
    ));
}

#[test]
fn create_room_and_dm_validation() {
    let mut state = ready_state("");
    state.dispatch(Action::CreateRoom {
        kind: proto::RoomKind::Group,
        name: "  design  ".into(),
        topic: "  topic ".into(),
        member_ids: vec!["u-a".into(), "u-me".into(), "u-a".into()],
    });
    match state.take_effects().as_slice() {
        [
            Effect::CreateRoom {
                kind: proto::RoomKind::Group,
                name,
                topic,
                member_ids,
                workspace_id,
            },
        ] => {
            assert_eq!(name, "design");
            assert_eq!(topic, "topic");
            assert_eq!(member_ids, &vec!["u-a".to_owned()]);
            assert_eq!(workspace_id.as_deref(), Some("ws1"));
        }
        other => panic!("unexpected effects {other:?}"),
    }
    // DM requires exactly one other member.
    state.dispatch(Action::CreateRoom {
        kind: proto::RoomKind::Direct,
        name: String::new(),
        topic: String::new(),
        member_ids: vec![],
    });
    assert!(state.take_effects().is_empty());
    assert_eq!(state.last_error.as_ref().unwrap().code, "invalid_members");

    // Panel helper parses comma/space separated member ids.
    state.dispatch(Action::ToggleCreateRoom);
    state.dispatch(Action::SetCreateKind(proto::RoomKind::Direct));
    state.create_members = rune::TextEdit::new("u-a, u-b");
    state.dispatch(Action::CreateRoomFromPanel);
    assert!(state.take_effects().is_empty());
    state.create_members = rune::TextEdit::new("u-a");
    state.dispatch(Action::CreateRoomFromPanel);
    assert!(matches!(
        state.take_effects().as_slice(),
        [Effect::CreateRoom {
            kind: proto::RoomKind::Direct,
            ..
        }]
    ));

    // RoomCreated inserts owner membership and fetches history.
    let created = room("r3", proto::RoomKind::Group, "new", 0);
    state.dispatch(Action::RoomCreated(created));
    let effects = state.take_effects();
    assert!(
        effects
            .iter()
            .any(|e| matches!(e, Effect::UpdateRealtimeChannels { .. }))
    );
    assert_eq!(
        state.room_members["r3"]["u-me"].role,
        proto::MemberRole::Owner as i32
    );
    assert!(state.history("r3").initial_loaded);
}
