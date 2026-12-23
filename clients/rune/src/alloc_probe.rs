//! Opt-in allocation trace hook (`--features alloc-trace`, `FASTCHAT_ALLOC_TRACE=1`).
//!
//! The global allocator is installed only with the `alloc-trace` feature so
//! release/mobile builds keep the system allocator. When the env flag is set,
//! per-frame allocation deltas are accumulated and summarized on exit.

use std::sync::Mutex;

use chat_alloc_probe::{Counters, set_enabled, snapshot};

struct Trace {
    started: Counters,
    prev: Counters,
    boot: Option<Counters>,
    frames: u64,
    frame_alloc_calls: u64,
    frame_alloc_bytes: u64,
    frame_realloc_calls: u64,
    frame_realloc_bytes: u64,
    frame_dealloc_calls: u64,
    frame_dealloc_bytes: u64,
    peak_live: u64,
}

static TRACE: Mutex<Option<Trace>> = Mutex::new(None);

fn env_enabled() -> bool {
    std::env::var_os("FASTCHAT_ALLOC_TRACE").is_some_and(|v| v != "0" && v != "false")
}

pub fn instrument(app: rune::App<chat_rune::AppState>) -> rune::App<chat_rune::AppState> {
    if !env_enabled() {
        return app;
    }
    set_enabled(true);
    let started = snapshot();
    *TRACE.lock().unwrap() = Some(Trace {
        started,
        prev: started,
        boot: None,
        frames: 0,
        frame_alloc_calls: 0,
        frame_alloc_bytes: 0,
        frame_realloc_calls: 0,
        frame_realloc_bytes: 0,
        frame_dealloc_calls: 0,
        frame_dealloc_bytes: 0,
        peak_live: started.live.max(0) as u64,
    });
    app.on_frame_encoded(|_| on_frame())
}

fn on_frame() {
    let now = snapshot();
    let Ok(mut guard) = TRACE.lock() else {
        return;
    };
    let Some(t) = guard.as_mut() else {
        return;
    };
    let delta = now.delta(t.prev);
    t.prev = now;
    if t.boot.is_none() {
        t.boot = Some(now.delta(t.started));
    } else {
        t.frames += 1;
        t.frame_alloc_calls += delta.alloc_calls;
        t.frame_alloc_bytes += delta.alloc_bytes;
        t.frame_realloc_calls += delta.realloc_calls;
        t.frame_realloc_bytes += delta.realloc_bytes;
        t.frame_dealloc_calls += delta.dealloc_calls;
        t.frame_dealloc_bytes += delta.dealloc_bytes;
    }
    t.peak_live = t.peak_live.max(now.peak);
}

pub fn report_exit() {
    let Some(t) = TRACE.lock().ok().and_then(|mut g| g.take()) else {
        return;
    };
    set_enabled(false);
    let total = snapshot().delta(t.started);
    let frames = t.frames.max(1) as f64;
    if let Some(boot) = t.boot {
        println!(
            "alloc-trace boot: alloc={} bytes={} realloc={} dealloc={} peak_live={}",
            boot.alloc_calls, boot.alloc_bytes, boot.realloc_calls, boot.dealloc_calls, boot.peak
        );
    }
    println!(
        "alloc-trace frames={} avg_alloc_calls={:.1} avg_alloc_bytes={:.1} avg_realloc_calls={:.1} avg_dealloc_calls={:.1} peak_live={} retained_live={}",
        t.frames,
        t.frame_alloc_calls as f64 / frames,
        t.frame_alloc_bytes as f64 / frames,
        t.frame_realloc_calls as f64 / frames,
        t.frame_dealloc_calls as f64 / frames,
        t.peak_live,
        total.live.max(0)
    );
    println!(
        "alloc-trace total: alloc={} bytes={} realloc={} realloc_bytes={} dealloc={} dealloc_bytes={} peak_live={}",
        total.alloc_calls,
        total.alloc_bytes,
        total.realloc_calls,
        total.realloc_bytes,
        total.dealloc_calls,
        total.dealloc_bytes,
        total.peak
    );
}
