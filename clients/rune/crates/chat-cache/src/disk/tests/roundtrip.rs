use super::*;
use crate::codec::{RoomSnapshot, StoredRoomMeta, encode_room};
use crate::disk::{BLOBS, CacheConfig, CorruptionPolicy, DiskCache, METAS, ROOMS};
use crate::error::CacheError;

#[test]
fn room_meta_blob_round_trip_usage_and_reopen() {
    let dir = TempDir::new("roundtrip");
    let root = dir.cache_dir();
    let cache = DiskCache::open(root.clone()).unwrap();
    assert!(root.join("cache.redb").is_file());
    assert!(cache.get_room("r1").unwrap().is_none());
    assert!(cache.load_meta("r1").unwrap().is_none());
    assert!(cache.get_blob("doc-1").unwrap().is_none());

    let snap = snapshot("r1", 5, 20);
    cache.store_room(&snap).unwrap();
    assert_eq!(cache.get_room("r1").unwrap(), Some(snap));

    // Overwrite replaces; usage tracks payload bytes only.
    let usage_one = cache.usage().unwrap();
    let snap2 = snapshot("r1", 3, 20);
    cache.store_room(&snap2).unwrap();
    assert_eq!(cache.get_room("r1").unwrap(), Some(snap2));
    let usage_two = cache.usage().unwrap();
    assert_eq!(usage_two.room_entries, 1);
    assert!(usage_two.room_bytes < usage_one.room_bytes);
    assert_eq!(usage_two.total_bytes, usage_two.room_bytes);

    cache
        .save_meta(&StoredRoomMeta {
            room_id: "r1".into(),
            last_seq: 50,
            read_seq: 42,
        })
        .unwrap();
    cache
        .save_meta(&StoredRoomMeta {
            room_id: "r2".into(),
            last_seq: 9,
            read_seq: 9,
        })
        .unwrap();
    let meta = cache.load_meta("r1").unwrap().unwrap();
    assert_eq!(meta.last_seq, 50);
    assert_eq!(meta.read_seq, 42);
    let all = cache.all_meta().unwrap();
    assert_eq!(
        all.iter().map(|m| m.room_id.as_str()).collect::<Vec<_>>(),
        vec!["r1", "r2"]
    );

    cache.put_blob("doc-1", b"{\"revision\":3}").unwrap();
    cache.put_blob("forum-page-2", &[1u8, 2, 3]).unwrap();
    assert_eq!(
        cache.get_blob("doc-1").unwrap().unwrap(),
        b"{\"revision\":3}"
    );
    assert_eq!(
        cache.get_blob("forum-page-2").unwrap().unwrap(),
        vec![1, 2, 3]
    );
    assert!(cache.remove_blob("doc-1").unwrap());
    assert!(!cache.remove_blob("doc-1").unwrap());
    assert!(cache.get_blob("doc-1").unwrap().is_none());

    let usage = cache.usage().unwrap();
    assert_eq!(usage.room_entries, 1);
    assert_eq!(usage.meta_entries, 2);
    assert_eq!(usage.blob_entries, 1);
    assert_eq!(
        usage.total_bytes,
        usage.room_bytes + usage.meta_bytes + usage.blob_bytes
    );
    assert_eq!(usage.max_bytes, CacheConfig::default().max_bytes);
    assert!(usage.db_file_bytes > 0);

    assert!(cache.remove_room("r1").unwrap());
    assert!(!cache.remove_room("r1").unwrap());
    assert!(cache.get_room("r1").unwrap().is_none());
    assert!(cache.load_meta("r1").unwrap().is_none());
    assert_eq!(cache.all_meta().unwrap().len(), 1);

    // Reopen rebuilds from the redb file.
    drop(cache);
    let reopened = DiskCache::open(root.clone()).unwrap();
    assert_eq!(
        reopened.get_blob("forum-page-2").unwrap().unwrap(),
        vec![1, 2, 3]
    );
    assert_eq!(reopened.load_meta("r2").unwrap().unwrap().last_seq, 9);
    let reopened_usage = reopened.usage().unwrap();
    assert_eq!(reopened_usage.room_entries, 0);
    assert_eq!(reopened_usage.meta_entries, 1);
    assert_eq!(reopened_usage.blob_entries, 1);
    reopened.clear().unwrap();
    let cleared = reopened.usage().unwrap();
    assert_eq!(cleared.total_bytes, 0);
    assert_eq!(
        cleared.room_entries + cleared.meta_entries + cleared.blob_entries,
        0
    );
    // Cache remains usable after clear.
    reopened.put_blob("after", b"ok").unwrap();
    assert_eq!(reopened.get_blob("after").unwrap().unwrap(), b"ok");
}

#[test]
fn invalid_inputs_and_keys_rejected_without_writes() {
    let dir = TempDir::new("invalid");
    let cache = DiskCache::open(dir.cache_dir()).unwrap();
    for bad in [
        "",
        ".",
        "..",
        "../escape",
        "a/b",
        "a\\b",
        "x y",
        &"k".repeat(129),
    ] {
        assert!(matches!(
            cache.get_room(bad),
            Err(CacheError::InvalidKey { .. })
        ));
        assert!(matches!(
            cache.put_blob(bad, b"x"),
            Err(CacheError::InvalidKey { .. })
        ));
        assert!(matches!(
            cache.remove_blob(bad),
            Err(CacheError::InvalidKey { .. })
        ));
    }
    assert!(matches!(
        cache.store_room(&RoomSnapshot::new("bad/id", 1, 0, vec![])),
        Err(CacheError::InvalidKey { .. })
    ));
    assert_eq!(cache.usage().unwrap().total_bytes, 0);

    let bad_cfg = CacheConfig {
        max_bytes: 0,
        ..CacheConfig::default()
    };
    assert!(matches!(
        DiskCache::open_with_config(dir.path().join("bad"), bad_cfg),
        Err(CacheError::InvalidConfig(_))
    ));
    let default_cfg = CacheConfig::default();
    let bad_cfg = CacheConfig {
        max_entry_bytes: default_cfg.max_bytes + 1,
        ..default_cfg
    };
    assert!(matches!(
        DiskCache::open_with_config(dir.path().join("bad"), bad_cfg),
        Err(CacheError::InvalidConfig(_))
    ));
    let bad_cfg = CacheConfig {
        max_messages_per_room: 0,
        ..CacheConfig::default()
    };
    assert!(matches!(
        DiskCache::open_with_config(dir.path().join("bad"), bad_cfg),
        Err(CacheError::InvalidConfig(_))
    ));

    // A room larger than the configured message cap is rejected at store
    // time, so it can never be written in a form load would reject.
    let small_cap = DiskCache::open_with_config(
        dir.path().join("cap"),
        CacheConfig {
            max_messages_per_room: 3,
            ..CacheConfig::default()
        },
    )
    .unwrap();
    assert!(matches!(
        small_cap.store_room(&snapshot("r1", 4, 5)),
        Err(CacheError::InvalidInput(_))
    ));
    assert!(small_cap.get_room("r1").unwrap().is_none());
}

#[test]
fn oversized_entry_is_rejected_and_not_written() {
    let dir = TempDir::new("oversize");
    let cache = DiskCache::open_with_config(
        dir.cache_dir(),
        CacheConfig {
            max_bytes: 4096,
            max_entry_bytes: 4096,
            max_messages_per_room: 200,
            max_rooms: 8,
            cache_size_bytes: 64 * 1024,
            on_corrupt: CorruptionPolicy::Delete,
        },
    )
    .unwrap();
    let snap = snapshot("r1", 20, 500); // > 4096 bytes
    assert!(matches!(
        cache.store_room(&snap),
        Err(CacheError::TooLarge { .. })
    ));
    assert!(cache.get_room("r1").unwrap().is_none());
    assert!(matches!(
        cache.put_blob("big", &vec![1u8; 5000]),
        Err(CacheError::TooLarge { .. })
    ));
    assert_eq!(cache.usage().unwrap().total_bytes, 0);
}

#[test]
fn invalid_payloads_are_removed_and_reported_as_corrupt() {
    let dir = TempDir::new("badpayload");
    let root = dir.cache_dir();
    let cache = DiskCache::open(root.clone()).unwrap();
    let snap = snapshot("r1", 4, 10);
    cache.store_room(&snap).unwrap();
    cache
        .save_meta(&StoredRoomMeta {
            room_id: "r1".into(),
            last_seq: 4,
            read_seq: 1,
        })
        .unwrap();
    cache.put_blob("doc", b"payload").unwrap();
    drop(cache);

    // Inject garbage payloads directly through redb (simulates partial
    // corruption/bad data while the DB structure itself stays valid).
    {
        let db = raw_db(&root.join("cache.redb"));
        let txn = db.begin_write().unwrap();
        {
            let mut rooms = txn.open_table(ROOMS).unwrap();
            rooms.insert("r1", &b"not-protobuf"[..]).unwrap();
            let mut metas = txn.open_table(METAS).unwrap();
            metas.insert("r1", &b"bad-meta"[..]).unwrap();
            let mut blobs = txn.open_table(BLOBS).unwrap();
            blobs.insert("doc", &b"still-a-blob"[..]).unwrap();
            blobs.insert("r2", &[0xff, 0xfe][..]).unwrap();
        }
        txn.commit().unwrap();
    }
    let cache = DiskCache::open(root.clone()).unwrap();
    assert!(matches!(cache.get_room("r1"), Err(CacheError::Corrupt(_))));
    assert!(cache.get_room("r1").unwrap().is_none());
    assert_eq!(cache.usage().unwrap().room_entries, 0);
    assert!(matches!(cache.load_meta("r1"), Err(CacheError::Corrupt(_))));
    assert!(cache.load_meta("r1").unwrap().is_none());
    // Blobs are opaque: arbitrary bytes are valid.
    assert_eq!(cache.get_blob("doc").unwrap().unwrap(), b"still-a-blob");

    // all_meta silently removes a corrupt metadata row.
    cache
        .save_meta(&StoredRoomMeta {
            room_id: "r9".into(),
            last_seq: 3,
            read_seq: 1,
        })
        .unwrap();
    drop(cache);
    {
        let db = raw_db(&root.join("cache.redb"));
        let txn = db.begin_write().unwrap();
        {
            let mut metas = txn.open_table(METAS).unwrap();
            metas.insert("r9", &b"bad"[..]).unwrap();
        }
        txn.commit().unwrap();
    }
    let cache = DiskCache::open(root.clone()).unwrap();
    assert!(cache.all_meta().unwrap().is_empty());
    assert!(cache.load_meta("r9").unwrap().is_none());

    // A room payload larger than max_entry_bytes is rejected on load.
    drop(cache);
    let big = RoomSnapshot::new("big", 1, 0, vec![msg("big", 1, &"z".repeat(300))]);
    let encoded = encode_room(&big).unwrap();
    {
        let db = raw_db(&root.join("cache.redb"));
        let txn = db.begin_write().unwrap();
        {
            let mut rooms = txn.open_table(ROOMS).unwrap();
            rooms.insert("big", encoded.as_slice()).unwrap();
        }
        txn.commit().unwrap();
    }
    let tight = DiskCache::open_with_config(
        root,
        CacheConfig {
            max_bytes: 1024 * 1024,
            max_entry_bytes: 100,
            max_messages_per_room: 200,
            max_rooms: 64,
            cache_size_bytes: 64 * 1024,
            on_corrupt: CorruptionPolicy::Delete,
        },
    )
    .unwrap();
    assert!(matches!(tight.get_room("big"), Err(CacheError::Corrupt(_))));
    assert!(tight.get_room("big").unwrap().is_none());
}
