use std::fs;

use super::super::*;
use super::*;
use crate::codec::{RoomSnapshot, StoredRoomMeta, encode_room};
use crate::disk::{CacheConfig, CorruptionPolicy, DiskCache};
use crate::error::CacheError;

#[test]
fn corrupt_or_truncated_database_is_quarantined_or_deleted_and_recreated() {
    let dir = TempDir::new("corruptdb");
    let root = dir.cache_dir();
    let cache = DiskCache::open(root.clone()).unwrap();
    cache.store_room(&snapshot("r1", 3, 10)).unwrap();
    drop(cache);
    let db_path = root.join("cache.redb");
    assert!(db_path.is_file());
    let good_len = fs::metadata(&db_path).unwrap().len();
    assert!(good_len > 0);

    // 1) Garbage file -> default Quarantine renames + starts fresh.
    fs::write(&db_path, b"this is not a redb database").unwrap();
    let cache = DiskCache::open(root.clone()).unwrap_or_else(|e| panic!("open garbage: {e:?}"));
    assert!(cache.get_room("r1").unwrap().is_none());
    assert!(root.join("cache.redb.corrupt").is_file());
    assert!(cache.put_blob("ok", b"fresh").is_ok());
    drop(cache);

    // 2) Damaged valid DB -> Delete policy removes it and recreates.
    let valid = fs::read(&db_path).unwrap();
    // Damage the database header/structure (keep magic) so the integrity
    // check must reject it.
    let mut damaged = valid.clone();
    let damage_end = damaged.len().min(4096);
    for byte in &mut damaged[64..damage_end] {
        *byte = 0xff;
    }
    fs::write(&db_path, &damaged[..]).unwrap();
    let deleted = DiskCache::open_with_config(
        root.clone(),
        CacheConfig {
            on_corrupt: CorruptionPolicy::Delete,
            ..CacheConfig::default()
        },
    )
    .unwrap();
    assert!(deleted.get_blob("ok").unwrap().is_none());
    assert!(!root.join("cache.redb.corrupt").exists());
    // DB is usable again.
    deleted.put_blob("after", b"works").unwrap();
    assert_eq!(deleted.get_blob("after").unwrap().unwrap(), b"works");
    drop(deleted);

    // 2b) Truncated database (magic intact, rest missing) -> rejected on
    // open and recreated instead of panicking.
    let full = fs::read(&db_path).unwrap();
    fs::write(&db_path, &full[..64.min(full.len())]).unwrap();
    let cache = DiskCache::open(root.clone()).unwrap_or_else(|e| panic!("open truncated: {e:?}"));
    assert!(cache.get_blob("after").unwrap().is_none());
    assert!(root.join("cache.redb.corrupt").is_file());
    assert!(cache.put_blob("post-truncate", b"ok").is_ok());
    drop(cache);

    // 3) clear() removes a stale quarantine copy too.
    fs::write(&db_path, b"garbage again").unwrap();
    let cache = DiskCache::open(root.clone()).unwrap();
    assert!(root.join("cache.redb.corrupt").is_file());
    cache.clear().unwrap();
    assert!(!root.join("cache.redb.corrupt").exists());
}

#[test]
fn exclusive_handle_rejects_second_open() {
    let dir = TempDir::new("locked");
    let cache = DiskCache::open(dir.cache_dir()).unwrap();
    let err = DiskCache::open(dir.cache_dir());
    match err {
        Err(CacheError::Backend(msg)) => assert!(
            msg.contains("already open") || msg.contains("lock") || msg.contains("Lock"),
            "unexpected message: {msg}"
        ),
        other => panic!("expected backend lock error, got {other:?}"),
    }
    cache.put_blob("x", b"1").unwrap();
}

#[test]
fn quota_evicts_least_recently_used_and_keeps_new_write() {
    let dir = TempDir::new("quota");
    let snap = snapshot("r1", 20, 100);
    let one_room = encode_room(&snap).unwrap().len() as u64;
    let config = CacheConfig {
        max_bytes: one_room * 3 + 100,
        max_entry_bytes: one_room + 100,
        max_messages_per_room: 200,
        max_rooms: 10,
        cache_size_bytes: 128 * 1024,
        on_corrupt: CorruptionPolicy::Quarantine,
    };
    let cache = DiskCache::open_with_config(dir.cache_dir(), config.clone()).unwrap();
    for idx in 0..6 {
        cache
            .store_room(&snapshot(&format!("r{idx}"), 20, 100))
            .unwrap();
    }
    let usage = cache.usage().unwrap();
    assert!(usage.total_bytes <= config.max_bytes, "{usage:?}");
    assert!(usage.room_entries >= 1 && usage.room_entries <= 3);
    // Newest retained, oldest evicted (writes use monotonic clock).
    assert!(cache.get_room("r5").unwrap().is_some());
    assert!(cache.get_room("r0").unwrap().is_none());

    // Reading an older cached room refreshes its in-memory recency.
    let cached: Vec<String> = (0..6)
        .map(|i| format!("r{i}"))
        .filter(|r| cache.get_room(r).unwrap().is_some())
        .collect();
    assert!(cached.len() >= 2);
    // Read r? oldest of the retained ones, then write r6 -> another room
    // (not the just-read one, not r6) is evicted.
    drop(cache);
    let dir2 = TempDir::new("quota2");
    let cache = DiskCache::open_with_config(dir2.cache_dir(), config.clone()).unwrap();
    for idx in 0..3 {
        cache
            .store_room(&snapshot(&format!("r{idx}"), 20, 100))
            .unwrap();
    }
    // r0,r1,r2 fit exactly (<= quota). Touch r0; write r3 -> quota evicts
    // least-recently-used = r1 (not r0, not r2, not the new r3).
    assert!(cache.get_room("r0").unwrap().is_some());
    cache.store_room(&snapshot("r3", 20, 100)).unwrap();
    assert!(
        cache.get_room("r0").unwrap().is_some(),
        "read r0 should stay"
    );
    assert!(
        cache.get_room("r1").unwrap().is_none(),
        "r1 should be evicted"
    );
    assert!(cache.get_room("r2").unwrap().is_some());
    assert!(cache.get_room("r3").unwrap().is_some());
    assert!(cache.usage().unwrap().total_bytes <= config.max_bytes);

    // Evicting a room also drops its metadata row.
    cache
        .save_meta(&StoredRoomMeta {
            room_id: "r0".into(),
            last_seq: 20,
            read_seq: 10,
        })
        .unwrap();
    cache
        .save_meta(&StoredRoomMeta {
            room_id: "r2".into(),
            last_seq: 20,
            read_seq: 10,
        })
        .unwrap();
    cache
        .save_meta(&StoredRoomMeta {
            room_id: "r3".into(),
            last_seq: 20,
            read_seq: 10,
        })
        .unwrap();
    cache.store_room(&snapshot("r4", 20, 100)).unwrap();
    // Under quota pressure, oldest entry (metadata r0, written first) or
    // room r0 goes first; metadata tied to an evicted room is removed with
    // it, so no orphan meta for evicted rooms remains.
    let metas = cache.all_meta().unwrap();
    for meta in &metas {
        // Every room meta still present either has its room cached or the
        // room was never cached/evicted only as meta; check specifically
        // that evicted rooms lost their meta.
        if cache.get_room(&meta.room_id).unwrap().is_none() {
            assert_eq!(meta.room_id, "never-cached");
        }
    }
}

#[test]
fn max_rooms_caps_categories_and_prune_reports() {
    let dir = TempDir::new("maxrooms");
    let config = CacheConfig {
        max_bytes: 1024 * 1024,
        max_entry_bytes: 256 * 1024,
        max_messages_per_room: 200,
        max_rooms: 2,
        cache_size_bytes: 128 * 1024,
        on_corrupt: CorruptionPolicy::Quarantine,
    };
    let cache = DiskCache::open_with_config(dir.cache_dir(), config).unwrap();
    for idx in 0..5 {
        cache
            .store_room(&snapshot(&format!("r{idx}"), 1, 5))
            .unwrap();
        cache
            .save_meta(&StoredRoomMeta {
                room_id: format!("r{idx}"),
                last_seq: idx,
                read_seq: idx,
            })
            .unwrap();
        cache.put_blob(&format!("b{idx}"), b"blob-data").unwrap();
    }
    let usage = cache.usage().unwrap();
    assert_eq!(usage.room_entries, 2);
    assert_eq!(usage.meta_entries, 2);
    assert_eq!(usage.blob_entries, 2);
    assert!(cache.get_room("r4").unwrap().is_some());
    assert!(cache.load_meta("r4").unwrap().is_some());
    assert!(cache.get_blob("b4").unwrap().is_some());
    assert!(cache.get_room("r0").unwrap().is_none());
    let report = cache.prune().unwrap();
    assert_eq!(report, PruneReport::default());
}

#[test]
fn bounded_at_quota_for_1000_rooms_100k_messages() {
    let dir = TempDir::new("scale");
    let quota = 1024 * 1024; // 1 MiB logical payload quota
    let config = CacheConfig {
        max_bytes: quota,
        max_entry_bytes: 256 * 1024,
        max_messages_per_room: 200,
        max_rooms: 1024,
        cache_size_bytes: 256 * 1024,
        on_corrupt: CorruptionPolicy::Quarantine,
    };
    let cache = DiskCache::open_with_config(dir.cache_dir(), config).unwrap();
    for idx in 0..1000 {
        let room = format!("room-{idx}");
        let messages = (1..=100).map(|seq| msg(&room, seq, "m")).collect();
        cache
            .store_room(&RoomSnapshot::new(room, 100, 50, messages))
            .unwrap();
    }
    let usage = cache.usage().unwrap();
    assert!(usage.total_bytes <= quota, "{usage:?}");
    assert!(usage.room_entries > 0 && usage.room_entries < 1000);
    assert!(cache.get_room("room-999").unwrap().is_some());
    assert!(cache.get_room("room-0").unwrap().is_none());
    // redb file is bounded relative to quota after churn (COW + free
    // pages compacted by prune once past quota + slack).
    let before_prune = usage.db_file_bytes;
    cache.prune().unwrap();
    let after = cache.usage().unwrap();
    assert!(after.total_bytes <= quota);
    assert!(
        after.db_file_bytes
            <= quota
                .saturating_mul(2)
                .saturating_add((quota / 4).max(512 * 1024))
                .saturating_add(256 * 1024),
        "db file {} bytes (before prune {}, quota {quota})",
        after.db_file_bytes,
        before_prune
    );
}
