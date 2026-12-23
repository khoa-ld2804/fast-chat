//! Sidecar JSON, deterministic sheet rendering, and repo path helpers.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};

use chat_ui::theme::{Palette, scale};

use super::catalog::{FAMILIES, FONTS, SheetKind};
use super::render::{Rendered, check_and_maybe_render};

fn json_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

pub(super) fn write_sidecar(path: &Path, rendered: &Rendered, palette: Palette, dark: bool, compact: bool, kind: SheetKind) {
    let (kind_name, family) = match kind {
        SheetKind::Family(f) => ("family", f.slug),
        SheetKind::Full => ("full", "all"),
        SheetKind::Theme(..) => ("theme", "overview"),
    };
    let mut js = String::new();
    let _ = writeln!(js, "{{");
    let _ = writeln!(js, "  \"kind\": \"{kind_name}\",");
    let _ = writeln!(js, "  \"family\": \"{family}\",");
    let _ = writeln!(js, "  \"palette\": \"{}\",", palette.id());
    let _ = writeln!(js, "  \"mode\": \"{}\",", if dark { "dark" } else { "light" });
    let _ = writeln!(js, "  \"context\": \"{}\",", if compact { "mobile" } else { "desktop" });
    let _ = writeln!(js, "  \"width\": {},", rendered.width);
    let _ = writeln!(js, "  \"height\": {},", rendered.height);
    let _ = writeln!(js, "  \"cells\": [");
    for (i, (id, r)) in rendered.cells.iter().enumerate() {
        let comma = if i + 1 == rendered.cells.len() { "" } else { "," };
        let _ = writeln!(
            js,
            "    {{\"id\": \"{}\", \"key\": \"gp::{}\", \"box\": [{:.2}, {:.2}, {:.2}, {:.2}]}}{comma}",
            json_escape(id),
            json_escape(id),
            r[0],
            r[1],
            r[2],
            r[3]
        );
    }
    let _ = writeln!(js, "  ]");
    let _ = writeln!(js, "}}");
    std::fs::write(path, js).expect("write sidecar json");
}

pub(super) fn sheet_stem(slug: &str, dark: bool, compact: bool) -> String {
    format!(
        "{}-{}-{}",
        slug,
        if dark { "dark" } else { "light" },
        if compact { "mobile" } else { "desktop" }
    )
}

pub(super) fn render_family_sheets(out_dir: &Path) {
    std::fs::create_dir_all(out_dir).unwrap();
    let _fonts = rune::text::with_fonts(FONTS, ("Geist", "Geist Mono"));
    let _ = scale::FONT_UI;
    for family in FAMILIES {
        for dark in [false, true] {
            for compact in [false, true] {
                let palette = Palette::Notebook;
                let r = check_and_maybe_render(
                    palette,
                    dark,
                    compact,
                    SheetKind::Family(family),
                    true,
                );
                assert_eq!(r.width, if compact { 390 } else { 1600 });
                let stem = sheet_stem(family.slug, dark, compact);
                std::fs::write(out_dir.join(format!("{stem}.png")), &r.png).unwrap();
                write_sidecar(
                    &out_dir.join(format!("{stem}.json")),
                    &r,
                    palette,
                    dark,
                    compact,
                    SheetKind::Family(family),
                );
            }
        }
    }
}

pub(super) fn render_theme_overviews(out_dir: &Path) {
    std::fs::create_dir_all(out_dir).unwrap();
    let _fonts = rune::text::with_fonts(FONTS, ("Geist", "Geist Mono"));
    for palette in Palette::ALL {
        for dark in [false, true] {
            let r = check_and_maybe_render(
                palette,
                dark,
                false,
                SheetKind::Theme(palette, dark),
                true,
            );
            let stem = sheet_stem(palette.id(), dark, false);
            std::fs::write(out_dir.join(format!("{stem}.png")), &r.png).unwrap();
            write_sidecar(
                &out_dir.join(format!("{stem}.json")),
                &r,
                palette,
                dark,
                false,
                SheetKind::Theme(palette, dark),
            );
        }
    }
}

pub(super) fn repo_root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../..")
        .canonicalize()
        .expect("repo root")
}
