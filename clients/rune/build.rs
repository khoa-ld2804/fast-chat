//! Embed the Windows application manifest when linking with MSVC.
//!
//! Rune's window host is already per-monitor-DPI aware at runtime; the
//! manifest (desktop/windows/fastchat.exe.manifest) adds explicit
//! PerMonitorV2 DPI, long-path, and Windows 10/11 compatibility declarations.
//! No-op on non-Windows targets and non-MSVC toolchains.

use std::path::Path;

fn main() {
    println!("cargo:rerun-if-changed=desktop/windows/fastchat.exe.manifest");

    println!("cargo:rustc-check-cfg=cfg(embedded_windows_manifest)");

    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() != Ok("windows") {
        return;
    }
    if std::env::var("CARGO_CFG_TARGET_ENV").as_deref() != Ok("msvc") {
        return;
    }
    let manifest = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("desktop")
        .join("windows")
        .join("fastchat.exe.manifest");
    if !manifest.is_file() {
        println!(
            "cargo:warning=Windows manifest missing at {}",
            manifest.display()
        );
        return;
    }
    println!("cargo:rustc-cfg=embedded_windows_manifest");
    println!("cargo:rustc-link-arg-bins=/MANIFEST:EMBED");
    println!(
        "cargo:rustc-link-arg-bins=/MANIFESTINPUT:{}",
        manifest.display()
    );
}
