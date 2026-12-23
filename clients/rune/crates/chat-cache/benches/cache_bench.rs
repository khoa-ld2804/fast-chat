//! Manual benchmark for the chat-cache codec, redb disk cache and ring buffers.
//!
//! Run:
//! `cargo bench -p chat-cache --offline --bench cache_bench`
//!
//! Prints latency percentiles, DB size/quota behaviour, RSS deltas while
//! reading cold data through the bounded redb page cache, scale behaviour for
//! 1000 rooms / 100k messages, churn/compaction growth, and estimated RAM
//! saved per cold room.

use std::fs;
use std::hint::black_box;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use chat_cache::codec::{decode_room, encode_room};
use chat_cache::{
    CacheConfig, CorruptionPolicy, DiskCache, RoomSnapshot, SeqRing,
};
use chat_proto::v1 as proto;

fn msg(room: &str, seq: i64, text: &str) -> proto::Message {
    proto::Message {
        id: format!("{room}-m{seq}"),
        room_id: room.into(),
        room_seq: seq,
        sender_id: "user-0001".into(),
        client_message_id: format!("c-{seq}"),
        text: text.into(),
        reply_to_message_id: if seq % 5 == 0 {
            format!("{room}-m{}", seq.saturating_sub(1))
        } else {
            String::new()
        },
        ..Default::default()
    }
}

fn room_messages(room: &str, count: i64, text_len: usize) -> Vec<proto::Message> {
    (1..=count)
        .map(|seq| msg(room, seq, &"x".repeat(text_len)))
        .collect()
}

fn stats(mut samples: Vec<Duration>) -> (Duration, Duration, Duration, Duration) {
    samples.sort();
    let sum: Duration = samples.iter().sum();
    let mean = sum / samples.len().max(1) as u32;
    let p50 = samples[samples.len() / 2];
    let p95 = samples[(samples.len() * 95 / 100).min(samples.len() - 1)];
    let max = *samples.last().unwrap();
    (mean, p50, p95, max)
}

fn fmt_us(d: Duration) -> String {
    format!("{:.1}us", d.as_secs_f64() * 1e6)
}

fn rss_kb() -> Option<i64> {
    let status = fs::read_to_string("/proc/self/status").ok()?;
    status
        .lines()
        .find_map(|line| line.strip_prefix("VmRSS:"))
        .and_then(|v| v.split_whitespace().next())
        .and_then(|v| v.parse().ok())
}

/// Rough heap footprint of one message inside `ChatStore` (struct + owned
/// strings/vecs approximated by protobuf encoded length + per-message index
/// overhead: BTreeMap node + by_id HashMap entry with duplicated id).
fn estimate_store_bytes(messages: &[proto::Message]) -> usize {
    use prost::Message;
    let mut total = 0usize;
    for m in messages {
        let heap_strings = m.encoded_len();
        total += std::mem::size_of::<proto::Message>() + heap_strings;
        total += m.id.len() + 32;
    }
    total
}

fn bench_temp_root() -> PathBuf {
    let base = if Path::new("/tmp/opencode").is_dir() {
        PathBuf::from("/tmp/opencode/chat-cache-bench")
    } else {
        std::env::temp_dir().join("chat-cache-bench")
    };
    let root = base.join(format!("run-{}", std::process::id()));
    let _ = fs::remove_dir_all(&root);
    root
}

fn bench_codec() {
    let messages = room_messages("r-bench", 200, 120);
    let snap = RoomSnapshot::new("r-bench", 200, 150, messages.clone());
    let encoded = encode_room(&snap).unwrap();
    let text_bytes: usize = messages.iter().map(|m| m.text.len()).sum();
    let mut enc = Vec::new();
    let mut dec = Vec::new();
    for _ in 0..300 {
        let t = Instant::now();
        let bytes = encode_room(&snap).unwrap();
        enc.push(t.elapsed());
        black_box(&bytes);
        let t = Instant::now();
        let out = decode_room(&bytes, "r-bench", 200).unwrap();
        dec.push(t.elapsed());
        black_box(&out);
    }
    let (em, _, ep95, _) = stats(enc);
    let (dm, _, dp95, _) = stats(dec);
    let mb = encoded.len() as f64 / (1024.0 * 1024.0);
    println!(
        "== codec: 200 messages, text={}B, payload={}B ({:.1}% overhead over text; redb value, no extra frame) ==",
        text_bytes,
        encoded.len(),
        (encoded.len().saturating_sub(text_bytes)) as f64 / text_bytes.max(1) as f64 * 100.0
    );
    println!(
        "encode: mean={} p95={} ({:.1} MB/s); decode: mean={} p95={} ({:.1} MB/s)",
        fmt_us(em),
        fmt_us(ep95),
        mb / em.as_secs_f64().max(1e-9),
        fmt_us(dm),
        fmt_us(dp95),
        mb / dm.as_secs_f64().max(1e-9),
    );
    assert!(dm < Duration::from_millis(100), "decode room exceeded 100ms");
}

fn bench_disk_io(root: &Path) {
    let cache_root = root.join("io");
    let cache = DiskCache::open(cache_root.clone()).unwrap();
    let room = "r-cold";
    let snapshot = RoomSnapshot::new(room, 200, 150, room_messages(room, 200, 120));
    let payload_len = encode_room(&snapshot).unwrap().len();
    let iterations = 100;
    let mut writes = Vec::new();
    let mut reads = Vec::new();
    for _ in 0..iterations {
        let t = Instant::now();
        cache.store_room(&snapshot).unwrap();
        writes.push(t.elapsed());
        let t = Instant::now();
        let loaded = cache.get_room(room).unwrap().expect("cached room");
        reads.push(t.elapsed());
        assert_eq!(loaded.messages.len(), 200);
        black_box(&loaded);
    }
    let (wm, _, wp95, wmax) = stats(writes);
    let (rm, _, rp95, rmax) = stats(reads);
    println!(
        "== disk cache: one 200-message room ({}B payload), {iterations} store/get pairs ==",
        payload_len
    );
    println!(
        "store_room: mean={} p95={} max={}",
        fmt_us(wm),
        fmt_us(wp95),
        fmt_us(wmax)
    );
    println!(
        "get_room (warm): mean={} p95={} max={}  (target <=100ms)",
        fmt_us(rm),
        fmt_us(rp95),
        fmt_us(rmax)
    );
    assert!(rmax < Duration::from_millis(100), "cold room load exceeded 100ms");
    let usage = cache.usage().unwrap();
    println!(
        "usage: logical={}B (quota {}B), db_file={}B (redb overhead x{:.2} for 1 room)",
        usage.total_bytes,
        usage.max_bytes,
        usage.db_file_bytes,
        usage.db_file_bytes as f64 / usage.total_bytes.max(1) as f64
    );

    // Generic blob path (document/forum/project snapshot).
    let blob = vec![42u8; 32 * 1024];
    let mut bw = Vec::new();
    let mut br = Vec::new();
    for _ in 0..50 {
        let t = Instant::now();
        cache.put_blob("doc-page", &blob).unwrap();
        bw.push(t.elapsed());
        let t = Instant::now();
        let got = cache.get_blob("doc-page").unwrap().unwrap();
        br.push(t.elapsed());
        assert_eq!(got.len(), blob.len());
    }
    let (bwm, _, bwp95, _) = stats(bw);
    let (brm, _, brp95, _) = stats(br);
    println!(
        "blob 32KiB: put mean={} p95={}; get mean={} p95={}",
        fmt_us(bwm),
        fmt_us(bwp95),
        fmt_us(brm),
        fmt_us(brp95)
    );
    drop(cache);

    // Cold reopen: first read after reopening the DB is the realistic
    // "select cold room after boot" path.
    let t = Instant::now();
    let reopened = DiskCache::open(cache_root).unwrap();
    let open_latency = t.elapsed();
    let mut cold = Vec::new();
    for _ in 0..20 {
        let t = Instant::now();
        let loaded = reopened.get_room(room).unwrap().expect("cached room");
        assert_eq!(loaded.messages.len(), 200);
        cold.push(t.elapsed());
        black_box(&loaded);
    }
    let (cm, _, cp95, cmax) = stats(cold);
    println!(
        "reopen DiskCache: {:?}; first/get after reopen: mean={} p95={} max={}",
        open_latency,
        fmt_us(cm),
        fmt_us(cp95),
        fmt_us(cmax)
    );
    drop(reopened);

    // RSS while reading 60 distinct cold rooms (2.4 MB text total) with the
    // default 2 MiB page cache vs cache_size 0. Values are dropped each loop.
    for (label, cache_size_bytes) in [("2MiB-cache", 2 * 1024 * 1024), ("0-cache", 0)] {
        let dir = root.join(format!("rss-{label}"));
        let config = CacheConfig {
            cache_size_bytes,
            ..CacheConfig::default()
        };
        let cache = DiskCache::open_with_config(dir, config).unwrap();
        for idx in 0..60 {
            let room = format!("cold-{idx}");
            let snap = RoomSnapshot::new(room.clone(), 200, 100, room_messages(&room, 200, 200));
            cache.store_room(&snap).unwrap();
        }
        let rss_before = rss_kb();
        let mut total_read_bytes = 0usize;
        for idx in 0..60 {
            let room = format!("cold-{idx}");
            if let Ok(Some(snap)) = cache.get_room(&room) {
                total_read_bytes += snap.messages.iter().map(|m| m.text.len()).sum::<usize>();
                black_box(&snap);
            }
        }
        let rss_after = rss_kb();
        match (rss_before, rss_after) {
            (Some(before), Some(after)) => println!(
                "RSS [{label}] 60 sequential cold reads ({} text bytes, values dropped): before={}kB after={}kB delta={}kB",
                total_read_bytes,
                before,
                after,
                after - before
            ),
            _ => println!("RSS unavailable on this platform"),
        }
    }
}

fn bench_scale(root: &Path) {
    let cache_root = root.join("scale");
    let quota = 4 * 1024 * 1024u64;
    let config = CacheConfig {
        max_bytes: quota,
        max_entry_bytes: 512 * 1024,
        max_messages_per_room: 200,
        max_rooms: 1024,
        cache_size_bytes: 512 * 1024,
        on_corrupt: CorruptionPolicy::Quarantine,
    };
    let cache = DiskCache::open_with_config(cache_root.clone(), config.clone()).unwrap();
    let t = Instant::now();
    // 1000 rooms x 100 messages = 100,000 messages.
    for idx in 0..1000 {
        let room = format!("room-{idx:04}");
        let messages = (1..=100)
            .map(|seq| msg(&room, seq, "hello from a cold room message"))
            .collect();
        cache
            .store_room(&RoomSnapshot::new(room, 100, 50, messages))
            .unwrap();
    }
    let fill = t.elapsed();
    let usage = cache.usage().unwrap();
    println!("== scale: 1000 rooms / 100k messages, quota={quota}B ==");
    println!(
        "fill: {:?} ({:.0} rooms/s), cached_rooms={}, logical_bytes={}, db_file_bytes={} (<= quota+slack after prune)",
        fill,
        fill.as_secs_f64().max(1e-9) * 1000.0,
        usage.room_entries,
        usage.total_bytes,
        usage.db_file_bytes
    );
    assert!(usage.total_bytes <= quota);
    assert!(usage.room_entries > 0 && usage.room_entries < 1000);
    let key = "room-0999";
    let t = Instant::now();
    let hit = cache.get_room(key).unwrap();
    let hit_latency = t.elapsed();
    let miss = cache.get_room("room-0000").unwrap();
    let t = Instant::now();
    let report = cache.prune().unwrap();
    let prune_latency = t.elapsed();
    let after = cache.usage().unwrap();
    println!(
        "warm load newest={:?}; evicted miss={}; prune={:?} removed={} -> db_file_bytes={} logical={}",
        hit_latency,
        miss.is_none(),
        prune_latency,
        report.removed_entries(),
        after.db_file_bytes,
        after.total_bytes
    );
    assert!(hit.is_some());
    assert!(after.total_bytes <= quota);
    let ops_start = Instant::now();
    for idx in 0..200 {
        let mut snap = snapshot_for(&format!("room-{:04}", 800 + idx % 100));
        snap.messages[0].text = format!("churn-{idx}-{}", "y".repeat(80));
        cache.store_room(&snap).unwrap();
    }
    let churn = ops_start.elapsed();
    let churn_usage = cache.usage().unwrap();
    let t = Instant::now();
    cache.compact().unwrap();
    let compact_latency = t.elapsed();
    let compacted = cache.usage().unwrap();
    println!(
        "churn 200 overwrites: {:?}; db_file_bytes after churn={} -> after compact={} (compact {:?}); logical={}",
        churn,
        churn_usage.db_file_bytes,
        compacted.db_file_bytes,
        compact_latency,
        compacted.total_bytes
    );

    drop(cache);
    let t = Instant::now();
    let reopened = DiskCache::open_with_config(cache_root, config).unwrap();
    let reopen = t.elapsed();
    println!(
        "reopen (redb open + integrity check + quota scan): {:?} over {} entries ({}B logical)",
        reopen,
        reopened.usage().unwrap().room_entries,
        reopened.usage().unwrap().total_bytes
    );
}

fn snapshot_for(room: &str) -> RoomSnapshot {
    RoomSnapshot::new(room, 100, 50, room_messages(room, 100, 30))
}

fn bench_memory_and_ring() {
    let rooms = 32;
    let messages_per_room = 200;
    let text_len = 400;
    let one_room_messages = room_messages("r-mem", messages_per_room, text_len);
    let est_per_room = estimate_store_bytes(&one_room_messages);
    let encoded_per_room = encode_room(&RoomSnapshot::new(
        "r-mem",
        messages_per_room,
        0,
        one_room_messages.clone(),
    ))
    .unwrap()
    .len();
    let store_ram = est_per_room * rooms;
    let active_one = est_per_room;
    println!("== memory: {rooms} rooms x {messages_per_room} msgs x {text_len}B text ==");
    println!(
        "estimated ChatStore RAM for all rooms: ~{:.1} MiB; one active room in RAM: ~{:.1} KiB; disk payload per room: {:.1} KiB; RAM saved by spilling {rooms} cold rooms: ~{:.1} MiB (disk payload ~{:.1} MiB)",
        store_ram as f64 / (1024.0 * 1024.0),
        active_one as f64 / 1024.0,
        encoded_per_room as f64 / 1024.0,
        (store_ram - active_one) as f64 / (1024.0 * 1024.0),
        (rooms - 1) as f64 * encoded_per_room as f64 / (1024.0 * 1024.0)
    );
    assert!(est_per_room > encoded_per_room);

    let mut ring = SeqRing::with_byte_budget(200, 256 * 1024);
    let payload_text = "x".repeat(text_len);
    let t = Instant::now();
    let mut evicted = 0usize;
    for seq in 1..=100_000i64 {
        let m = proto::Message {
            id: format!("m{seq}"),
            room_id: "r-ring".into(),
            room_seq: seq,
            sender_id: "user-1".into(),
            text: payload_text.clone(),
            ..Default::default()
        };
        let out = ring.push(seq, m, |m| m.text.len() + m.id.len() + 80);
        evicted += out.evicted.len();
    }
    let elapsed = t.elapsed();
    println!(
        "ring: 100k pushes through cap=200/budget=256KiB in {:?} ({:.0}ns/push incl. construction), evicted={}, retained={}, bytes={}",
        elapsed,
        elapsed.as_nanos() as f64 / 100_000.0,
        evicted,
        ring.len(),
        ring.bytes()
    );
    assert!(ring.len() <= 200 && ring.bytes() <= 256 * 1024);
    assert_eq!(ring.last_seq(), Some(100_000));

    let mut prebuilt = Vec::new();
    for seq in 1..=100_000i64 {
        prebuilt.push(msg("r-ring", seq, &payload_text));
    }
    let mut ring = SeqRing::with_byte_budget(200, 256 * 1024);
    let t = Instant::now();
    for (idx, m) in prebuilt.iter().enumerate() {
        let out = ring.push(idx as i64 + 1, m.clone(), |m| m.text.len() + m.id.len() + 80);
        black_box(&out);
    }
    let push_only = t.elapsed();
    println!(
        "ring push-only (clone + weight + evict, cap=200): {:.0}ns/push",
        push_only.as_nanos() as f64 / 100_000.0
    );
}

fn main() {
    let root = bench_temp_root();
    fs::create_dir_all(&root).unwrap();
    println!("chat-cache bench (temp root: {})", root.display());
    bench_codec();
    bench_disk_io(&root);
    bench_scale(&root);
    bench_memory_and_ring();
    let _ = fs::remove_dir_all(&root);
    if let Some(parent) = root.parent() {
        let _ = fs::remove_dir(parent);
    }
}
