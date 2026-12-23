//! Layout checks, rendered sheet metadata, and PNG encoding.

use chat_ui::theme::Palette;
use rune::render::{Gpu, OFFSCREEN_FORMAT, Offscreen, Renderer};
use rune::{Env, Runtime};

use super::catalog::{DESKTOP_WIDTH, MOBILE_WIDTH, SheetKind, expected_ids};
use super::sheet_view::sheet_view;
use super::state::GoldenState;

fn rects_overlap(a: [f32; 4], b: [f32; 4], tol: f32) -> bool {
    a[0] + tol < b[0] + b[2]
        && b[0] + tol < a[0] + a[2]
        && a[1] + tol < b[1] + b[3]
        && b[1] + tol < a[1] + a[3]
}

pub(super) struct Rendered {
    pub(super) width: u32,
    pub(super) height: u32,
    pub(super) png: Vec<u8>,
    pub(super) cells: Vec<(String, [f32; 4])>,
    pub(super) warnings: Vec<String>,
}

pub(super) fn check_and_maybe_render(
    palette: Palette,
    dark: bool,
    compact: bool,
    kind: SheetKind,
    render: bool,
) -> Rendered {
    let width = if compact { MOBILE_WIDTH } else { DESKTOP_WIDTH };
    let ids = expected_ids(kind);
    // First pass: natural content height with a generous probe viewport.
    let mut probe = if compact { 24000.0 } else { 12000.0 };
    let mut height;
    let mut cells;
    let mut warnings;
    loop {
        let state = GoldenState::new(palette, dark, compact, kind);
        let mut rt = Runtime::new(state, sheet_view, (width, probe), Env::new(false, 1.0));
        rt.frame(0.0);
        let (root, _) = rt.presented("gp-sheet").expect("sheet root rect");
        assert!(
            root[2] >= width - 0.5,
            "sheet root narrower than viewport: {root:?} vs {width} (compact={compact})"
        );
        let pad = if compact { 16.0 } else { 32.0 };
        let (content, _) = rt.presented("gp-content").expect("sheet content rect");
        let content_h = content[1] + content[3] + pad;
        if content_h > probe - 1.0 {
            assert!(probe < 60000.0, "sheet content exceeded probe height ({content_h}, compact={compact})");
            probe = (content_h + 64.0).min(60000.0);
            continue;
        }
        // Every expected component cell must exist, be non-empty, in bounds,
        // and not overlap a sibling.
        let mut rects = Vec::new();
        for id in &ids {
            let key = format!("gp::{id}");
            let (rect, _) = rt
                .presented(&key)
                .unwrap_or_else(|| panic!("missing cell {key} (compact={compact}, dark={dark})"));
            assert!(
                rect[2] > 0.0 && rect[3] > 0.0,
                "{key} collapsed: {rect:?}"
            );
            assert!(
                rect[0] >= -0.5 && rect[0] + rect[2] <= width + 0.5,
                "{key} overflows horizontally at width {width} (compact={compact}): {rect:?}"
            );
            assert!(
                rect[1] >= -0.5 && rect[1] + rect[3] <= content_h + 0.5,
                "{key} overflows vertical bounds: {rect:?} vs {content_h}"
            );
            rects.push((*id, rect));
        }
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
        let overflow = rt.overflow_warnings();
        assert!(
            overflow.is_empty(),
            "overflow warnings (palette={}, dark={dark}, compact={compact}): {overflow:#?}",
            palette.id()
        );
        warnings = overflow.iter().map(|w| format!("{w:?}")).collect();
        let content_h = (content[1] + content[3] + pad).ceil() as u32;
        height = content_h;
        cells = rects;
        if !render {
            return Rendered {
                width: width as u32,
                height,
                png: Vec::new(),
                cells: cells
                    .into_iter()
                    .map(|(id, r)| (id.to_string(), r))
                    .collect(),
                warnings,
            };
        }
        if height >= probe as u32 {
            assert!(probe < 60000.0, "probe height saturated");
            probe += 256.0;
            continue;
        }
        // Final render pass at exact crop height.
        let state = GoldenState::new(palette, dark, compact, kind);
        let mut rt = Runtime::new(state, sheet_view, (width, height as f32), Env::new(false, 1.0));
        rt.frame(0.0);
        let (content2, _) = rt.presented("gp-content").expect("sheet content rect");
        assert!(
            (content2[1] + content2[3] + pad).ceil() as u32 <= height,
            "final sheet grew taller: {content2:?} vs {height}"
        );
        let png = render_offscreen(&mut rt, width as u32, height).expect("headless GPU renderer");
        return Rendered {
            width: width as u32,
            height,
            png,
            cells: cells
                .into_iter()
                .map(|(id, r)| (id.to_string(), r))
                .collect(),
            warnings,
        };
    }
}

/* --------------------------------- render --------------------------------- */

fn render_offscreen(rt: &mut Runtime<GoldenState>, width: u32, height: u32) -> Option<Vec<u8>> {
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
        rgba.chunks_exact(4).any(|px| [px[0], px[1], px[2]] != first),
        "frame appears blank"
    );
    Some(encode_png(width, height, &rgba))
}

/// Dependency-free deterministic PNG encoder (RGBA8, zlib stored blocks).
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
    let stride = (width * 4) as usize;
    let mut raw = Vec::with_capacity((stride + 1) * height as usize);
    for y in 0..height as usize {
        raw.push(0);
        raw.extend_from_slice(&rgba[y * stride..(y + 1) * stride]);
    }
    let mut zlib = vec![0x78, 0x01];
    let mut pos = 0;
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
