//! Golden parity test bodies: catalog coverage, generation, and gate.

use std::collections::BTreeSet;
use std::path::Path;
use std::process::Command;

use chat_ui::kit::*;
use chat_ui::theme::{Palette, scale};

use super::catalog::{FAMILIES, FONTS, SheetKind, TMP, all_ids, THEME_REPS};
use super::render::check_and_maybe_render;
use super::sheets_b::{
    render_family_sheets, render_theme_overviews, repo_root, sheet_stem, write_sidecar,
};


pub(super) fn golden_catalog_covers_all_51_canonical_components() {
    let ids = all_ids();
    assert_eq!(ids.len(), 51, "golden matrix must list 51 components");
    let unique: BTreeSet<&str> = ids.iter().copied().collect();
    assert_eq!(unique.len(), 51, "duplicate component IDs in golden matrix");
    let catalog: BTreeSet<&str> = CATALOG.iter().map(|entry| entry.name).collect();
    assert_eq!(catalog.len(), CATALOG_COUNT);
    let golden: BTreeSet<&str> = ids.iter().copied().collect();
    let missing: Vec<&str> = catalog.difference(&golden).copied().collect();
    let extra: Vec<&str> = golden.difference(&catalog).copied().collect();
    assert!(
        missing.is_empty() && extra.is_empty(),
        "golden matrix vs CATALOG mismatch: missing={missing:?} extra={extra:?}"
    );
    for id in THEME_REPS {
        assert!(golden.contains(id), "theme representative {id} is not canonical");
    }
}


fn run_python(script: &str, args: &[&str]) -> String {
    let repo = repo_root();
    let output = Command::new("python3")
        .arg(repo.join("scripts").join(script))
        .args(args)
        .current_dir(&repo)
        .output()
        .unwrap_or_else(|e| panic!("failed to run python3 {script}: {e}"));
    let stdout = String::from_utf8_lossy(&output.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&output.stderr).into_owned();
    assert!(
        output.status.success(),
        "python3 {script} failed ({:?})\n--- stdout ---\n{stdout}\n--- stderr ---\n{stderr}",
        output.status
    );
    stdout
}

pub(super) fn generate_goldens() {
    render_family_sheets(Path::new(TMP).join("raw").as_path());
    render_theme_overviews(Path::new(TMP).join("themes").as_path());
    eprintln!(
        "raw sheets written to {TMP}/raw and {TMP}/themes; now run: python3 scripts/golden_parity.py build"
    );
}

pub(super) fn golden_parity_gate() {
    let _fonts = rune::text::with_fonts(FONTS, ("Geist", "Geist Mono"));
    let _ = scale::FONT_UI;

    // 1) Primary committed goldens: Notebook light/dark x desktop/mobile, all
    //    6 families. Discord/other themes are covered by the all-10-theme
    //    layout gate + rendered theme overviews + CSS token parity below.
    let actual_dir = Path::new(TMP).join("actual");
    let _ = std::fs::remove_dir_all(&actual_dir);
    std::fs::create_dir_all(&actual_dir).unwrap();
    let mut first_png: Option<Vec<u8>> = None;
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
                assert!(r.height > 200, "{} sheet too short", family.slug);
                assert!(r.warnings.is_empty());
                let stem = sheet_stem(family.slug, dark, compact);
                std::fs::write(actual_dir.join(format!("{stem}.png")), &r.png).unwrap();
                write_sidecar(
                    &actual_dir.join(format!("{stem}.json")),
                    &r,
                    palette,
                    dark,
                    compact,
                    SheetKind::Family(family),
                );
                if first_png.is_none() && !compact && !dark {
                    first_png = Some(r.png.clone());
                }
            }
        }
    }

    // Determinism spot-check: a fresh runtime on one sheet must be byte-identical.
    if let Some(first) = first_png {
        let family = FAMILIES
            .iter()
            .find(|f| f.slug == "controls")
            .expect("controls family");
        let again = check_and_maybe_render(
            Palette::Notebook,
            false,
            false,
            SheetKind::Family(family),
            true,
        );
        assert_eq!(first, again.png, "golden render must be deterministic");
    }

    // 2) All 10 themes: layout + overflow gate for all 51 components at both
    //    desktop (1600) and compact mobile (390) widths.
    for palette in Palette::ALL {
        for dark in [false, true] {
            for compact in [false, true] {
                let r = check_and_maybe_render(palette, dark, compact, SheetKind::Full, false);
                assert!(r.cells.len() == 51);
            }
        }
    }

    // 3) All 10 themes: rendered overview sheet (desktop) with swatches +
    //    representative specimens; compact layout checked too.
    let themes_actual = Path::new(TMP).join("theme-overviews");
    let _ = std::fs::remove_dir_all(&themes_actual);
    std::fs::create_dir_all(&themes_actual).unwrap();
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
            std::fs::write(themes_actual.join(format!("{stem}.png")), &r.png).unwrap();
            write_sidecar(
                &themes_actual.join(format!("{stem}.json")),
                &r,
                palette,
                dark,
                false,
                SheetKind::Theme(palette, dark),
            );
            let _ = check_and_maybe_render(
                palette,
                dark,
                true,
                SheetKind::Theme(palette, dark),
                false,
            );
        }
    }

    // 4) Python gate: pixel-compare committed goldens, verify index/manifest
    //    coverage, component->sheet/cell mapping, sizes and README freshness.
    let stdout = run_python(
        "golden_parity.py",
        &[
            "verify",
            "--actual",
            actual_dir.to_str().unwrap(),
            "--themes",
            themes_actual.to_str().unwrap(),
        ],
    );
    eprintln!("{stdout}");
}
