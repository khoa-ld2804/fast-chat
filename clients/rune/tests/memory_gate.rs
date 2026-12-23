//! Ignored release-memory gate for the native Rune client.
//!
//! Run on a Linux host with a display/session (windowed CPU painter) and,
//! for the live scenario, the local stack seeded by `boot_fixture`:
//!
//! `cargo test -p chat-rune --test memory_gate --offline -- --ignored --nocapture`
//!
//! Invokes `scripts/memory-bench.sh`, which samples `/proc/PID/smaps_rollup`
//! (RSS + PSS) and `VmHWM` for the real rendered window across idle, every
//! screen × palette × light/dark × locale, and all-loaded live signed-in data.
//! Fails when any gated scenario exceeds 40,000,000 bytes RSS or PSS.

use std::process::Command;

#[test]
#[ignore = "runs the full windowed/live memory benchmark over 3+ minutes"]
fn native_client_stays_under_40_mb_rss_and_pss() {
    let root = env!("CARGO_MANIFEST_DIR");
    let script = format!("{root}/scripts/memory-bench.sh");
    assert!(
        std::path::Path::new(&script).is_file(),
        "missing {script}"
    );
    let out = Command::new("bash")
        .arg(&script)
        .current_dir(root)
        .env("MEMORY_BENCH_SOAK_SECS", "180")
        .env("MEMORY_BENCH_REQUIRE_LIVE", "1")
        .output()
        .expect("run scripts/memory-bench.sh");
    let stdout = String::from_utf8_lossy(&out.stdout);
    let stderr = String::from_utf8_lossy(&out.stderr);
    println!("{stdout}");
    eprintln!("{stderr}");
    assert!(
        out.status.success(),
        "memory bench failed (status {:?})",
        out.status.code()
    );
    assert!(
        stdout.contains("demo-idle-1"),
        "bench did not report demo idle samples"
    );
    assert!(
        stdout.contains("demo-all-1"),
        "bench did not report all-state samples"
    );
}
