//! Push registration validation and payload state tests.

use super::*;

#[test]
fn push_validation_and_payload_state() {
    assert_eq!(PushPlatformId::ALL.len(), 3);
    assert_eq!(
        PushPlatformId::from_platform(chat_platform::PushPlatform::Apns),
        PushPlatformId::Ios
    );
    assert_eq!(
        PushPlatformId::from_platform(chat_platform::PushPlatform::Fcm),
        PushPlatformId::Android
    );
    assert_eq!(
        PushPlatformId::from_platform(chat_platform::PushPlatform::Desktop),
        PushPlatformId::Web
    );

    let reg = PushRegistration::new(PushPlatformId::Ios, " abc ", " device ").unwrap();
    assert_eq!(reg.token, "abc");
    assert_eq!(reg.device_id, "device");
    assert_eq!(
        PushRegistration::new(PushPlatformId::Ios, "  ", "d").unwrap_err(),
        SettingsError::InvalidPushToken
    );
    assert_eq!(
        PushRegistration::new(PushPlatformId::Ios, "x".repeat(4097), "d").unwrap_err(),
        SettingsError::InvalidPushToken
    );
    assert_eq!(
        PushRegistration::new(PushPlatformId::Ios, "x", "d".repeat(65)).unwrap_err(),
        SettingsError::InvalidDeviceId
    );
    let multibyte = "é".repeat(64);
    assert!(PushRegistration::new(PushPlatformId::Ios, "x", multibyte).is_ok());
    assert!(PushRegistration::new(PushPlatformId::Ios, "x", "é".repeat(65)).is_err());
    assert!(PushRegistration::new(PushPlatformId::Web, "x", "").is_ok());

    let mut state = PushState::new();
    assert!(!state.is_registered());
    state.register(reg.clone()).unwrap();
    assert!(state.is_registered());
    assert_eq!(state.registered.as_ref().unwrap().token, "abc");
    state.unregister("other-token").unwrap();
    assert!(state.is_registered());
    state.unregister("  abc ").unwrap();
    assert!(!state.is_registered());

    let mut payloads = PushPayloadState::default();
    payloads
        .receive_json(
            r#"{"kind":"mention","title":"Mai mentioned you","body":"Can you review?","roomId":"r-general","messageId":"m_1","workspaceId":"ws_1","deepLink":"fastchat://room/r-general"}"#,
        )
        .unwrap();
    assert_eq!(payloads.received, 1);
    let last = payloads.last.as_ref().unwrap();
    assert_eq!(last.kind, PushPayloadKind::Mention);
    // Default: generic lock-screen-safe copy (no message content).
    assert_eq!(last.title, "");
    assert_eq!(last.body, "");
    assert_eq!(last.room_id.as_deref(), Some("r-general"));
    assert_eq!(last.deep_link.as_deref(), Some("fastchat://room/r-general"));
    assert_eq!(PushPayload::parse(&last.to_json()).unwrap(), *last);

    // Explicit opt-in retains raw content.
    payloads.set_allow_content(true);
    payloads
        .receive_json(r#"{"kind":"mention","title":"Mai mentioned you","body":"Can you review?"}"#)
        .unwrap();
    let opt_in = payloads.last.as_ref().unwrap();
    assert_eq!(opt_in.title, "Mai mentioned you");
    assert_eq!(opt_in.body, "Can you review?");

    // Unsafe deep links are rejected.
    for bad_link in [
        "javascript:alert(1)",
        "http://x.test",
        "//evil.test",
        "data:text/html,x",
    ] {
        assert!(
            PushPayload::parse(&format!(r#"{{"title":"x","deepLink":"{bad_link}"}}"#)).is_err()
        );
    }
    assert!(PushPayload::parse(r#"{"deepLink":"/room/r-1"}"#).is_ok());
    assert!(PushPayload::parse(r#"{"deepLink":"https://chat.example/room/1"}"#).is_ok());

    let too_big = PushPayload {
        title: "t".repeat(257),
        ..PushPayload::default()
    };
    assert!(payloads.receive(too_big).is_err());
    assert_eq!(payloads.received, 2);
    let bad_body = PushPayload {
        body: "b".repeat(4097),
        ..PushPayload::default()
    };
    assert!(payloads.receive(bad_body).is_err());
    assert!(PushPayload::parse("not json").is_err());
    payloads.clear();
    assert!(payloads.last.is_none());

    let mut controller = SettingsController::in_memory();
    controller
        .dispatch(Action::RegisterPush(reg.clone()))
        .unwrap();
    assert_eq!(controller.state().push.registered.as_ref().unwrap(), &reg);
    controller
        .receive_push_payload_json(r#"{"kind":"dm","title":"New DM","body":"hi"}"#)
        .unwrap();
    assert_eq!(controller.state().payloads.received, 1);
    controller
        .dispatch(Action::UnregisterPush("abc".into()))
        .unwrap();
    assert!(controller.state().push.registered.is_none());
}
