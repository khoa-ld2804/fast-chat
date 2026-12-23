//! Counting-allocator budget probe for the native Rune views.
//!
//! Run:
//! `FASTCHAT_ALLOC_TRACE=1 cargo test -p chat-rune --test alloc_probe --offline -- --nocapture`
//! Budget gate:
//! `FASTCHAT_ALLOC_BUDGET=1 cargo test -p chat-rune --test alloc_probe --offline`
//!
//! Every snapshot scene is warmed for 3 frames, then measured for
//! `FASTCHAT_ALLOC_ITERS` (default 24) invalidated frames. The report covers
//! scene boot, runtime warmup, per-frame alloc/realloc/dealloc calls and bytes,
//! view-only allocation, live/peak heap and teardown frees. `FASTCHAT_ALLOC_BUDGET=1`
//! enforces the ceilings recorded below.

use std::alloc::{GlobalAlloc, Layout, System};
use std::cell::Cell;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicU64, Ordering};

use chat_rune::{AppState, SCENES, view};
use rune::{Cx, El, Env, Runtime};

thread_local! {
    static VIEW_ALLOCS: Cell<u64> = const { Cell::new(0) };
    static VIEW_REALLOCS: Cell<u64> = const { Cell::new(0) };
    static VIEW_BYTES: Cell<u64> = const { Cell::new(0) };
}

fn probe_view(state: &AppState, cx: &mut Cx<AppState>) -> El {
    let before = snapshot();
    let out = view(state, cx);
    let after = snapshot();
    VIEW_ALLOCS.with(|c| c.set(c.get() + (after.alloc_calls - before.alloc_calls)));
    VIEW_REALLOCS.with(|c| c.set(c.get() + (after.realloc_calls - before.realloc_calls)));
    VIEW_BYTES.with(|c| c.set(c.get() + (after.alloc_bytes - before.alloc_bytes)));
    out
}

struct Probe;

static TRACK: AtomicBool = AtomicBool::new(false);
static ALLOC_CALLS: AtomicU64 = AtomicU64::new(0);
static ALLOC_BYTES: AtomicU64 = AtomicU64::new(0);
static REALLOC_CALLS: AtomicU64 = AtomicU64::new(0);
static REALLOC_BYTES: AtomicU64 = AtomicU64::new(0);
static DEALLOC_CALLS: AtomicU64 = AtomicU64::new(0);
static DEALLOC_BYTES: AtomicU64 = AtomicU64::new(0);
static LIVE: AtomicI64 = AtomicI64::new(0);
static PEAK: AtomicU64 = AtomicU64::new(0);

#[inline]
fn track_growth(new_size: u64) {
    let live = LIVE.fetch_add(new_size as i64, Ordering::Relaxed) + new_size as i64;
    if live > 0 && TRACK.load(Ordering::Relaxed) {
        PEAK.fetch_max(live as u64, Ordering::Relaxed);
    }
}

#[inline]
fn track_growth_realloc(old_size: usize, new_size: usize) {
    let live = LIVE.fetch_add(new_size as i64 - old_size as i64, Ordering::Relaxed)
        + new_size as i64
        - old_size as i64;
    if live > 0 && TRACK.load(Ordering::Relaxed) {
        PEAK.fetch_max(live as u64, Ordering::Relaxed);
    }
}

unsafe impl GlobalAlloc for Probe {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        let ptr = unsafe { System.alloc(layout) };
        if !ptr.is_null() {
            track_growth(layout.size() as u64);
            if TRACK.load(Ordering::Relaxed) {
                ALLOC_CALLS.fetch_add(1, Ordering::Relaxed);
                ALLOC_BYTES.fetch_add(layout.size() as u64, Ordering::Relaxed);
            }
        }
        ptr
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        let ptr = unsafe { System.alloc_zeroed(layout) };
        if !ptr.is_null() {
            track_growth(layout.size() as u64);
            if TRACK.load(Ordering::Relaxed) {
                ALLOC_CALLS.fetch_add(1, Ordering::Relaxed);
                ALLOC_BYTES.fetch_add(layout.size() as u64, Ordering::Relaxed);
            }
        }
        ptr
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        let out = unsafe { System.realloc(ptr, layout, new_size) };
        if !out.is_null() {
            track_growth_realloc(layout.size(), new_size);
            if TRACK.load(Ordering::Relaxed) {
                REALLOC_CALLS.fetch_add(1, Ordering::Relaxed);
                REALLOC_BYTES.fetch_add(new_size as u64, Ordering::Relaxed);
            }
        }
        out
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        LIVE.fetch_sub(layout.size() as i64, Ordering::Relaxed);
        if TRACK.load(Ordering::Relaxed) {
            DEALLOC_CALLS.fetch_add(1, Ordering::Relaxed);
            DEALLOC_BYTES.fetch_add(layout.size() as u64, Ordering::Relaxed);
        }
        unsafe { System.dealloc(ptr, layout) }
    }
}

#[global_allocator]
static ALLOC: Probe = Probe;

#[derive(Clone, Copy, Default)]
struct Totals {
    alloc_calls: u64,
    alloc_bytes: u64,
    realloc_calls: u64,
    realloc_bytes: u64,
    dealloc_calls: u64,
    dealloc_bytes: u64,
    live: i64,
    peak: u64,
}

fn snapshot() -> Totals {
    Totals {
        alloc_calls: ALLOC_CALLS.load(Ordering::Relaxed),
        alloc_bytes: ALLOC_BYTES.load(Ordering::Relaxed),
        realloc_calls: REALLOC_CALLS.load(Ordering::Relaxed),
        realloc_bytes: REALLOC_BYTES.load(Ordering::Relaxed),
        dealloc_calls: DEALLOC_CALLS.load(Ordering::Relaxed),
        dealloc_bytes: DEALLOC_BYTES.load(Ordering::Relaxed),
        live: LIVE.load(Ordering::Relaxed),
        peak: PEAK.load(Ordering::Relaxed),
    }
}

struct Mark(Totals);

impl Mark {
    fn new() -> Self {
        let base = LIVE.load(Ordering::Relaxed).max(0) as u64;
        PEAK.store(base, Ordering::Relaxed);
        TRACK.store(true, Ordering::Relaxed);
        Self(snapshot())
    }
}

impl Drop for Mark {
    fn drop(&mut self) {
        TRACK.store(false, Ordering::Relaxed);
    }
}

#[derive(Clone, Copy, Default)]
struct Frame {
    alloc_calls: u64,
    alloc_bytes: u64,
    realloc_calls: u64,
    realloc_bytes: u64,
    dealloc_calls: u64,
    dealloc_bytes: u64,
    net: i64,
    peak: u64,
}

fn measure(f: impl FnOnce()) -> Frame {
    let _mark = Mark::new();
    let start = snapshot();
    f();
    let end = snapshot();
    Frame {
        alloc_calls: end.alloc_calls - start.alloc_calls,
        alloc_bytes: end.alloc_bytes - start.alloc_bytes,
        realloc_calls: end.realloc_calls - start.realloc_calls,
        realloc_bytes: end.realloc_bytes - start.realloc_bytes,
        dealloc_calls: end.dealloc_calls - start.dealloc_calls,
        dealloc_bytes: end.dealloc_bytes - start.dealloc_bytes,
        net: end.live - start.live,
        peak: end.peak,
    }
}

fn add_frame(acc: &mut Frame, f: Frame) {
    acc.alloc_calls += f.alloc_calls;
    acc.alloc_bytes += f.alloc_bytes;
    acc.realloc_calls += f.realloc_calls;
    acc.realloc_bytes += f.realloc_bytes;
    acc.dealloc_calls += f.dealloc_calls;
    acc.dealloc_bytes += f.dealloc_bytes;
    acc.net += f.net;
    acc.peak = acc.peak.max(f.peak);
}

struct Row {
    name: &'static str,
    boot: Frame,
    setup: Frame,
    frames: Frame,
    idle: Frame,
    teardown: Frame,
    view_allocs: u64,
    view_reallocs: u64,
    view_bytes: u64,
}

#[test]
fn alloc_per_frame_scenes() {
    let trace = std::env::var_os("FASTCHAT_ALLOC_TRACE").is_some_and(|v| v != "0" && v != "false");
    let budget =
        std::env::var_os("FASTCHAT_ALLOC_BUDGET").is_some_and(|v| v != "0" && v != "false");
    let iters: usize = std::env::var("FASTCHAT_ALLOC_ITERS")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(24);

    let mut rows = Vec::new();
    for (name, apply) in SCENES {
        let mut booted = None;
        let boot = measure(|| {
            let mut state = AppState::demo();
            apply(&mut state);
            booted = Some(state);
        });
        let mut state = booted.expect("scene boot");
        let mobile = name.starts_with("mobile");
        let size = if mobile {
            (390.0, 844.0)
        } else {
            (1280.0, 800.0)
        };
        let mut rt = None;
        let setup = measure(|| {
            let mut runtime = Runtime::new(
                state,
                probe_view as fn(&AppState, &mut Cx<AppState>) -> El,
                size,
                Env::new(false, 1.0),
            );
            for _ in 0..3 {
                runtime.invalidate();
                runtime.frame(1.0 / 60.0);
            }
            rt = Some(runtime);
        });
        let mut rt = rt.expect("runtime warmup");
        let view_start = (
            VIEW_ALLOCS.with(Cell::get),
            VIEW_REALLOCS.with(Cell::get),
            VIEW_BYTES.with(Cell::get),
        );
        let mut sum = Frame::default();
        for _ in 0..iters {
            let f = measure(|| {
                rt.invalidate();
                rt.frame(1.0 / 60.0);
            });
            add_frame(&mut sum, f);
        }
        let view_end = (
            VIEW_ALLOCS.with(Cell::get),
            VIEW_REALLOCS.with(Cell::get),
            VIEW_BYTES.with(Cell::get),
        );
        let idle = measure(|| {
            rt.frame(1.0 / 60.0);
        });
        let teardown = measure(|| drop(rt));
        rows.push(Row {
            name,
            boot,
            setup,
            frames: sum,
            idle,
            teardown,
            view_allocs: view_end.0 - view_start.0,
            view_reallocs: view_end.1 - view_start.1,
            view_bytes: view_end.2 - view_start.2,
        });
    }

    if !trace && !budget {
        return;
    }

    const WIDTH: usize = 22;
    println!(
        "\n{:<WIDTH$} {:>8} {:>9} {:>8} {:>9} {:>8} {:>7} {:>9} {:>8} {:>9} {:>8}",
        "scene",
        "allocs/f",
        "bytes/f",
        "realloc/f",
        "dealloc/f",
        "view_a/f",
        "vbytes/f",
        "boot_a",
        "boot_bytes",
        "net/f",
        "peak/f"
    );
    let mut totals = Frame::default();
    let mut view_calls = 0u64;
    let mut view_reallocs = 0u64;
    let mut view_bytes = 0u64;
    let mut boot_calls = 0u64;
    let mut boot_bytes = 0u64;
    let mut setup_calls = 0u64;
    let mut teardown_freed = 0u64;
    let mut idle_calls = 0u64;
    for row in &rows {
        let n = iters as f64;
        println!(
            "{:<WIDTH$} {:>8.0} {:>9.0} {:>8.1} {:>9.0} {:>8.0} {:>7.0} {:>9.0} {:>8.0} {:>+9.0} {:>8.0}",
            row.name,
            row.frames.alloc_calls as f64 / n,
            row.frames.alloc_bytes as f64 / n,
            row.frames.realloc_calls as f64 / n,
            row.frames.dealloc_calls as f64 / n,
            row.view_allocs as f64 / n,
            row.view_bytes as f64 / n,
            row.boot.alloc_calls,
            row.boot.alloc_bytes,
            row.frames.net as f64 / n,
            row.frames.peak as f64 / n
        );
        add_frame(&mut totals, row.frames);
        view_calls += row.view_allocs;
        view_reallocs += row.view_reallocs;
        view_bytes += row.view_bytes;
        boot_calls += row.boot.alloc_calls;
        boot_bytes += row.boot.alloc_bytes;
        setup_calls += row.setup.alloc_calls + row.setup.realloc_calls;
        teardown_freed += row.teardown.dealloc_calls;
        idle_calls += row.idle.alloc_calls;
    }
    let n = (iters * rows.len()) as f64;
    let scenes = rows.len() as f64;
    println!(
        "{:<WIDTH$} {:>8.0} {:>9.0} {:>8.1} {:>9.0} {:>8.0} {:>7.0} {:>9.0} {:>8.0} {:>+9.0} {:>8.0}",
        "AVERAGE",
        totals.alloc_calls as f64 / n,
        totals.alloc_bytes as f64 / n,
        totals.realloc_calls as f64 / n,
        totals.dealloc_calls as f64 / n,
        view_calls as f64 / n,
        view_bytes as f64 / n,
        boot_calls as f64 / scenes,
        boot_bytes as f64 / scenes,
        totals.net as f64 / n,
        totals.peak as f64 / n
    );
    println!(
        "view: {:.1} alloc calls + {:.1} realloc calls/frame, {:.0} bytes/frame; idle frames alloc {} calls total",
        view_calls as f64 / n,
        view_reallocs as f64 / n,
        view_bytes as f64 / n,
        idle_calls
    );
    println!(
        "boot: avg {:.0} alloc calls / {:.0} bytes per scene; warmup avg {:.0} calls; teardown avg {:.0} dealloc calls; frame net avg {:+.0} bytes",
        boot_calls as f64 / scenes,
        boot_bytes as f64 / scenes,
        setup_calls as f64 / scenes,
        teardown_freed as f64 / scenes,
        totals.net as f64 / n
    );
    if trace {
        let state = AppState::demo();
        let t = state.tokens(false);
        let frame = measure(|| {
            for _ in 0..10 {
                std::hint::black_box(t.paper_shape());
            }
        });
        println!(
            "paper_shape(light): allocs/shape={:.1}, bytes/shape={:.1}, realloc/shape={:.1}",
            frame.alloc_calls as f64 / 10.0,
            frame.alloc_bytes as f64 / 10.0,
            frame.realloc_calls as f64 / 10.0
        );
    }

    if budget {
        let avg_allocs = totals.alloc_calls as f64 / n;
        let avg_bytes = totals.alloc_bytes as f64 / n;
        let avg_view = view_calls as f64 / n;
        let avg_view_bytes = view_bytes as f64 / n;
        // Measured post-optimization: 343 allocs, 102 KB, 190 view allocs,
        // 61 KB view bytes (all-scene average). Ceilings leave a small margin
        // while catching redundant vector/row allocations per frame.
        assert!(
            avg_allocs <= 500.0,
            "alloc calls/frame regressed: {avg_allocs:.1}"
        );
        assert!(
            avg_bytes <= 135_000.0,
            "allocated bytes/frame regressed: {avg_bytes:.0}"
        );
        assert!(
            avg_view <= 280.0,
            "view alloc calls/frame regressed: {avg_view:.1}"
        );
        assert!(
            avg_view_bytes <= 80_000.0,
            "view bytes/frame regressed: {avg_view_bytes:.0}"
        );
        assert_eq!(totals.realloc_calls as f64 / n > 0.0, true);
    }
}
