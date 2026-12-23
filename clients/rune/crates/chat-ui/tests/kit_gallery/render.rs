//! Layout, rendering, PNG encoding, and snapshot verification for the gallery.

use rune::render::{Gpu, OFFSCREEN_FORMAT, Offscreen, Renderer};
use rune::{Env, Runtime};

use super::support::{CELL_KEYS, GalleryState};
use super::view::gallery_view;

fn rects_overlap(a: [f32; 4], b: [f32; 4], tol: f32) -> bool {
    a[0] + tol < b[0] + b[2]
        && b[0] + tol < a[0] + a[2]
        && a[1] + tol < b[1] + b[3]
        && b[1] + tol < a[1] + a[3]
}

fn render_offscreen(rt: &mut Runtime<GalleryState>, width: u32, height: u32) -> Option<Vec<u8>> {
    let gpu = Gpu::test_headless()?;
    let mut renderer = Renderer::new(&gpu.device, OFFSCREEN_FORMAT);
    let target = Offscreen::new(&gpu.device, width, height);
    rt.frame(0.0);
    renderer.render_runtime_to_offscreen(&gpu.device, &gpu.queue, &target, rt);
    let rgba = target.read(&gpu.device);
    assert_eq!(rgba.len(), (width * height * 4) as usize, "RGBA frame size");
    assert!(
        rgba.chunks_exact(4).all(|px| px[3] == 255),
        "frame must be fully opaque"
    );
    let first = [rgba[0], rgba[1], rgba[2]];
    assert!(
        rgba.chunks_exact(4)
            .any(|px| [px[0], px[1], px[2]] != first),
        "frame appears blank"
    );
    Some(encode_png(width, height, &rgba))
}

/// Dependency-free deterministic PNG encoder (RGBA8, zlib stored blocks) since
/// the workspace `rune` feature set excludes the `png` codec feature.
fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Vec<u8> {
    fn crc32(data: &[u8]) -> u32 {
        let mut crc = 0xFFFF_FFFFu32;
        for &b in data {
            crc ^= b as u32;
            for _ in 0..8 {
                let mask = (crc & 1).wrapping_neg();
                crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
            }
        }
        !crc
    }
    fn adler32(data: &[u8]) -> u32 {
        let (mut a, mut b) = (1u32, 0u32);
        for &byte in data {
            a = (a + byte as u32) % 65521;
            b = (b + a) % 65521;
        }
        (b << 16) | a
    }
    fn chunk(out: &mut Vec<u8>, kind: &[u8; 4], data: &[u8]) {
        out.extend_from_slice(&(data.len() as u32).to_be_bytes());
        let start = out.len();
        out.extend_from_slice(kind);
        out.extend_from_slice(data);
        let crc = crc32(&out[start..]);
        out.extend_from_slice(&crc.to_be_bytes());
    }

    let stride = width as usize * 4;
    let mut raw = Vec::with_capacity((stride + 1) * height as usize);
    for y in 0..height as usize {
        raw.push(0); // filter: None
        raw.extend_from_slice(&rgba[y * stride..(y + 1) * stride]);
    }
    let mut zlib = Vec::with_capacity(raw.len() + 64);
    zlib.extend_from_slice(&[0x78, 0x01]);
    let mut pos = 0usize;
    while pos < raw.len() {
        let len = (raw.len() - pos).min(65535);
        let last = pos + len == raw.len();
        zlib.push(if last { 1 } else { 0 });
        zlib.extend_from_slice(&(len as u16).to_le_bytes());
        zlib.extend_from_slice(&(!(len as u16)).to_le_bytes());
        zlib.extend_from_slice(&raw[pos..pos + len]);
        pos += len;
    }
    zlib.extend_from_slice(&adler32(&raw).to_be_bytes());

    let mut out = Vec::with_capacity(zlib.len() + 64);
    out.extend_from_slice(&[0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A]);
    let mut ihdr = Vec::with_capacity(13);
    ihdr.extend_from_slice(&width.to_be_bytes());
    ihdr.extend_from_slice(&height.to_be_bytes());
    ihdr.extend_from_slice(&[8, 6, 0, 0, 0]);
    chunk(&mut out, b"IHDR", &ihdr);
    chunk(&mut out, b"IDAT", &zlib);
    chunk(&mut out, b"IEND", &[]);
    out
}

pub(super) fn check_gallery(
    compact: bool,
    dark: bool,
    width: f32,
    height: f32,
    out_path: Option<&str>,
) -> Vec<u8> {
    let state = GalleryState::new(compact, dark);
    let mut rt = Runtime::new(state, gallery_view, (width, height), Env::new(false, 1.0));
    rt.frame(0.0);

    assert!(rt.find("kit-gallery").is_some(), "gallery root missing");
    let (root, _) = rt.presented("kit-gallery").expect("kit-gallery rect");
    assert!(
        root[2] > 0.0 && root[3] > 0.0,
        "gallery has zero size: {root:?}"
    );
    assert!(
        root[1] + root[3] <= height + 0.5,
        "gallery content is taller than viewport {height}: {root:?}"
    );

    // Every keyed cell exists, is inside the viewport, and is non-empty.
    let mut rects = Vec::with_capacity(CELL_KEYS.len());
    for key in CELL_KEYS {
        let (rect, _) = rt
            .presented(key)
            .unwrap_or_else(|| panic!("missing cell {key} (compact={compact})"));
        assert!(rect[2] > 0.0 && rect[3] > 0.0, "{key} collapsed: {rect:?}");
        assert!(
            rect[0] >= -0.5 && rect[0] + rect[2] <= width + 0.5,
            "{key} overflows horizontally at width {width} (compact={compact}): {rect:?}"
        );
        assert!(
            rect[1] >= -0.5 && rect[1] + rect[3] <= height + 0.5,
            "{key} overflows vertically at height {height} (compact={compact}): {rect:?}"
        );
        rects.push((*key, rect));
    }
    // No sibling gallery cell may clip or overlap another.
    for i in 0..rects.len() {
        for j in (i + 1)..rects.len() {
            let (ka, a) = rects[i];
            let (kb, b) = rects[j];
            assert!(
                !rects_overlap(a, b, 0.5),
                "cells overlap: {ka} {a:?} vs {kb} {b:?} (compact={compact})"
            );
        }
    }
    // Rune's horizontal overflow diagnostics catch unwrapped text/escapes.
    let warnings = rt.overflow_warnings();
    assert!(
        warnings.is_empty(),
        "overflow warnings (compact={compact}): {warnings:#?}"
    );

    let png = render_offscreen(&mut rt, width as u32, height as u32)
        .expect("headless GPU renderer unavailable");
    if let Some(path) = out_path {
        if let Some(parent) = std::path::Path::new(path).parent() {
            std::fs::create_dir_all(parent).unwrap();
        }
        std::fs::write(path, &png).unwrap();
        let meta = std::fs::metadata(path).unwrap();
        eprintln!(
            "wrote {path} ({} bytes, {width}x{height} logical)",
            meta.len()
        );
    }
    // Deterministic: a fresh runtime with the same state renders identical bytes.
    // (Re-rendering the *same* runtime re-rasterizes glyphs after warm-up, so
    // determinism is defined across clean runs, which is what snapshots mean.)
    let mut fresh = Runtime::new(
        GalleryState::new(compact, dark),
        gallery_view,
        (width, height),
        Env::new(false, 1.0),
    );
    let again = render_offscreen(&mut fresh, width as u32, height as u32).expect("second render");
    if png != again {
        let second = format!("/tmp/opencode/rune-kit/kit-gallery-second-{compact}-{dark}.png");
        std::fs::write(&second, &again).unwrap();
        eprintln!("non-deterministic render written to {second}");
    }
    assert_eq!(
        png, again,
        "snapshot render is not deterministic (compact={compact})"
    );
    png
}
