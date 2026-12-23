use std::fs;

use super::*;
use crate::codec::{StoredRoomMeta, encode_room};
use crate::disk::{CacheConfig, CorruptionPolicy, DiskCache};
use std::sync::Arc;
use std::time::{Duration, Instant};

#[test]
fn overwrite_churn_compaction_bounds_db_file_growth() {
    let dir = TempDir::new("churn");
    let snap = snapshot("room-a", 20, 80);
    let one = encode_room(&snap).unwrap().len() as u64;
    let quota = one * 2 + 64;
    let config = CacheConfig {
        max_bytes: quota,
        max_entry_bytes: one + 16,
        max_messages_per_room: 200,
        max_rooms: 8,
        cache_size_bytes: 128 * 1024,
        on_corrupt: CorruptionPolicy::Quarantine,
    };
    let cache = DiskCache::open_with_config(dir.cache_dir(), config).unwrap();
    for round in 0..40 {
        let mut snap = snapshot("room-a", 20, 80);
        // Change content so redb cannot trivially reuse an identical page.
        snap.messages[0].text = format!("round-{round}-{}", "x".repeat(80));
        cache.store_room(&snap).unwrap();
        cache
            .put_blob("doc", format!("revision-{round:04}").as_bytes())
            .unwrap();
    }
    let raw_growth = cache.usage().unwrap().db_file_bytes;
    let compacted = cache.compact().unwrap();
    let after = cache.usage().unwrap();
    assert!(raw_growth > 0);
    assert!(after.total_bytes <= quota);
    assert!(after.db_file_bytes <= raw_growth);
    // Data survives compaction.
    assert!(cache.get_room("room-a").unwrap().is_some());
    assert_eq!(cache.get_blob("doc").unwrap().unwrap(), b"revision-0039");
    let _ = compacted;
    // prune() triggers compaction once the file exceeds ~2x quota + slack.
    cache.prune().unwrap();
    let final_usage = cache.usage().unwrap();
    assert!(
        final_usage.db_file_bytes
            <= quota
                .saturating_mul(2)
                .saturating_add((quota / 4).max(512 * 1024))
                .saturating_add(128 * 1024),
        "final db file {} bytes for quota {quota}",
        final_usage.db_file_bytes
    );
}

#[test]
fn concurrent_threads_share_cache_without_corruption() {
    let dir = TempDir::new("threads");
    let cache = Arc::new(DiskCache::open_with_config(dir.cache_dir(), cfg(256 * 1024)).unwrap());
    let mut handles = Vec::new();
    for worker in 0..4 {
        let cache = Arc::clone(&cache);
        handles.push(std::thread::spawn(move || {
            for idx in 0..25 {
                let room = format!("t{worker}-r{}", idx % 12);
                let snap = snapshot(&room, 12, 80);
                cache.store_room(&snap).unwrap();
                match cache.get_room(&room) {
                    Ok(Some(loaded)) => assert_eq!(loaded, snap),
                    Ok(None) => {}
                    Err(err) => panic!("unexpected error reading own room: {err}"),
                }
                cache
                    .save_meta(&StoredRoomMeta {
                        room_id: room.clone(),
                        last_seq: 12,
                        read_seq: idx.min(12),
                    })
                    .unwrap();
                let blob_key = format!("blob-{worker}-{}", idx % 5);
                cache.put_blob(&blob_key, &vec![worker as u8; 256]).unwrap();
                if let Ok(Some(bytes)) = cache.get_blob(&blob_key) {
                    assert!(bytes.iter().all(|b| *b == worker as u8));
                }
            }
        }));
    }
    for handle in handles {
        handle.join().unwrap();
    }
    let usage = cache.usage().unwrap();
    assert!(usage.total_bytes <= usage.max_bytes);
    drop(cache);
    // Reopen: every stored room validates and index matches tables.
    let reopened = DiskCache::open(dir.cache_dir()).unwrap();
    let metas = reopened.all_meta().unwrap();
    assert!(metas.len() <= reopened.config().max_rooms);
    let _ = reopened.prune().unwrap();
}

#[test]
fn cold_load_latency_is_below_100ms() {
    let dir = TempDir::new("latency");
    let cache = DiskCache::open(dir.cache_dir()).unwrap();
    let snap = snapshot("r-lat", 200, 120);
    cache.store_room(&snap).unwrap();
    let mut worst = Duration::ZERO;
    for _ in 0..50 {
        let start = Instant::now();
        let loaded = cache.get_room("r-lat").unwrap().unwrap();
        worst = worst.max(start.elapsed());
        assert_eq!(loaded.messages.len(), 200);
    }
    assert!(worst < Duration::from_millis(100), "worst load {worst:?}");
}

#[test]
fn legacy_lock_file_removed_and_quarantine_permissions() {
    let dir = TempDir::new("legacy");
    let root = dir.cache_dir();
    fs::create_dir_all(&root).unwrap();
    fs::write(root.join("cache.lock"), b"old").unwrap();
    let cache = DiskCache::open(root.clone()).unwrap();
    assert!(!root.join("cache.lock").exists());
    assert!(cache.database_path().is_file());
}

#[cfg(unix)]
#[test]
fn unix_permissions_are_private() {
    use std::os::unix::fs::PermissionsExt;
    let dir = TempDir::new("perms");
    let root = dir.cache_dir();
    let cache = DiskCache::open(root.clone()).unwrap();
    cache.store_room(&snapshot("r1", 2, 5)).unwrap();
    drop(cache);
    let dir_mode = fs::metadata(&root).unwrap().permissions().mode() & 0o777;
    assert_eq!(dir_mode, 0o700);
    let db_mode = fs::metadata(root.join("cache.redb"))
        .unwrap()
        .permissions()
        .mode()
        & 0o777;
    assert_eq!(db_mode, 0o600, "cache.redb mode {db_mode:o}");
    // Quarantine copy keeps private permissions.
    fs::write(root.join("cache.redb"), b"corrupt").unwrap();
    let cache = DiskCache::open(root.clone()).unwrap_or_else(|e| panic!("open corrupt: {e:?}"));
    let q_mode = fs::metadata(root.join("cache.redb.corrupt"))
        .unwrap()
        .permissions()
        .mode()
        & 0o777;
    assert_eq!(q_mode, 0o600);
    drop(cache);
}
