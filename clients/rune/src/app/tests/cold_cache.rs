    use super::super::*;
    use std::time::Instant;

    #[test]
    fn inactive_room_spills_and_reloads_under_100ms() {
        let root =
            std::env::temp_dir().join(format!("fastchat-cold-test-{}", uuid::Uuid::new_v4()));
        let cache = chat_cache::DiskCache::open_with_config(
            &root,
            chat_cache::CacheConfig {
                max_bytes: 8 << 20,
                max_entry_bytes: 1 << 20,
                ..chat_cache::CacheConfig::default()
            },
        )
        .expect("open temp cache");
        let mut state = AppState::demo();
        state.cache = Some(Arc::new(cache));
        state.select_room("r-general");
        let before = state.messaging.store.messages("r-general").len();
        assert!(before > 0, "demo room has messages");
        state.select_room("r-design");
        assert!(
            state.messaging.store.messages("r-general").is_empty(),
            "left room dropped from RAM"
        );
        let snapshot = state
            .cache
            .as_ref()
            .unwrap()
            .get_room("r-general")
            .expect("cache read")
            .expect("room spilled to disk");
        assert_eq!(snapshot.messages.len(), before);
        let started = Instant::now();
        state.select_room("r-general");
        let elapsed = started.elapsed();
        assert_eq!(state.messaging.store.messages("r-general").len(), before);
        assert!(
            elapsed <= Duration::from_millis(100),
            "cold room reload took {elapsed:?}"
        );
        let _ = state.cache.as_ref().unwrap().clear();
        let _ = std::fs::remove_dir_all(root);
    }
