use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use chat_proto::v1 as proto;
use redb::Database;

use crate::codec::RoomSnapshot;
use crate::disk::{CacheConfig, CorruptionPolicy};

static TEST_SEQ: AtomicU64 = AtomicU64::new(0);

struct TempDir {
    path: PathBuf,
}

impl TempDir {
    fn new(tag: &str) -> Self {
        let seq = TEST_SEQ.fetch_add(1, Ordering::Relaxed);
        let base = if Path::new("/tmp/opencode").is_dir() {
            PathBuf::from("/tmp/opencode/chat-cache-tests")
        } else {
            std::env::temp_dir().join("chat-cache-tests")
        };
        let path = base.join(format!(
            "chat-cache-test-{}-{}-{}",
            std::process::id(),
            tag,
            seq
        ));
        let _ = fs::remove_dir_all(&path);
        fs::create_dir_all(&path).unwrap();
        Self { path }
    }

    fn path(&self) -> &Path {
        &self.path
    }

    fn cache_dir(&self) -> PathBuf {
        self.path.join("cache")
    }
}

impl Drop for TempDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

fn msg(room: &str, seq: i64, text: &str) -> proto::Message {
    proto::Message {
        id: format!("{room}-m{seq}"),
        room_id: room.into(),
        room_seq: seq,
        sender_id: "u1".into(),
        text: text.into(),
        ..Default::default()
    }
}

fn snapshot(room: &str, count: i64, text_len: usize) -> RoomSnapshot {
    let messages = (1..=count)
        .map(|seq| msg(room, seq, &"x".repeat(text_len)))
        .collect();
    RoomSnapshot::new(room, count, count / 2, messages)
}

fn cfg(max_bytes: u64) -> CacheConfig {
    CacheConfig {
        max_bytes,
        max_entry_bytes: max_bytes.min(8 * 1024 * 1024),
        max_messages_per_room: 200,
        max_rooms: 1024,
        cache_size_bytes: 256 * 1024,
        on_corrupt: CorruptionPolicy::Quarantine,
    }
}

fn raw_db(path: &Path) -> Database {
    let mut builder = redb::Builder::new();
    builder.set_cache_size(128 * 1024);
    builder.create(path).unwrap()
}

mod quota;
mod retention;
mod roundtrip;
