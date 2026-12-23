//! Manual accounting probe for the native app's resident in-memory data.
//!
//! Run:
//! `cargo test -p chat-rune --test memory_probe --offline -- --ignored --nocapture`
//!
//! Reports the resident-set delta of one demo `AppState` (all domains loaded)
//! and the average of seven further independent states, so shared lazy
//! statics are separated from per-instance domain data.

use chat_rune::AppState;

fn rss_kb() -> i64 {
    let status = std::fs::read_to_string("/proc/self/status").expect("read /proc/self/status");
    status
        .lines()
        .find_map(|line| line.strip_prefix("VmRSS:"))
        .and_then(|v| v.trim().split_whitespace().next())
        .and_then(|v| v.parse().ok())
        .expect("VmRSS in /proc/self/status")
}

#[test]
#[ignore = "manual memory accounting probe (reads /proc/self/status)"]
fn app_state_data_footprint() {
    let base = rss_kb();
    let first_state = Box::new(AppState::demo());
    let first = rss_kb() - base;
    let mut states = vec![first_state];
    let mut deltas = Vec::new();
    for _ in 0..7 {
        let before = rss_kb();
        states.push(Box::new(AppState::demo()));
        deltas.push(rss_kb() - before);
    }
    let mut sorted = deltas.clone();
    sorted.sort_unstable();
    let median = sorted[sorted.len() / 2];
    let total = rss_kb() - base;
    println!(
        "app_state_data_footprint baseline={base}kB first_delta={first}kB \
         incremental_kb={deltas:?} median_incremental={median}kB \
         total_8_states={total}kB per_state_avg={}kB",
        total / 8
    );
    // The demo state is tiny; a loaded-state copy must not be multi-MiB.
    assert!(
        median <= 1024,
        "demo AppState per-instance data grew beyond 1 MiB: {median} kB"
    );
}
