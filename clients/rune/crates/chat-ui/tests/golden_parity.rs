//! Golden visual parity matrix for the Rune component kit.
//!
//! Covers all 51 canonical components in `design/component-manifest.json`:
//! - deterministic 1600px desktop + 390px compact-mobile contact sheets grouped
//!   by family on Notebook light + dark, written as raw RGBA PNGs under
//!   `/tmp/opencode/golden/actual/` and checked against the optimized committed
//!   goldens under `design/golden/native/` by `scripts/golden_parity.py`;
//! - layout/overflow checks for all 51 components across all 10 themes
//!   (5 palettes x light/dark) on desktop and mobile;
//! - rendered theme overview sheets for all 10 themes;
//! - exact Rune-vs-web CSS token parity for all 10 themes.
//!
//! Regenerate committed goldens:
//!   cargo test -p chat-ui --test golden_parity -- --ignored generate_goldens
//!   python3 scripts/golden_parity.py build
//! Then verify:
//!   cargo test -p chat-ui --test golden_parity

#[path = "golden_parity/catalog.rs"]
mod catalog;
#[path = "golden_parity/css_parity.rs"]
mod css_parity;
#[path = "golden_parity/render.rs"]
mod render;
#[path = "golden_parity/sheet_view.rs"]
mod sheet_view;
#[path = "golden_parity/sheets_a.rs"]
mod sheets_a;
#[path = "golden_parity/sheets_b.rs"]
mod sheets_b;
#[path = "golden_parity/specimens.rs"]
mod specimens;
#[path = "golden_parity/specimens_controls.rs"]
mod specimens_controls;
#[path = "golden_parity/specimens_forms.rs"]
mod specimens_forms;
#[path = "golden_parity/specimens_forum.rs"]
mod specimens_forum;
#[path = "golden_parity/specimens_media.rs"]
mod specimens_media;
#[path = "golden_parity/specimens_overlays.rs"]
mod specimens_overlays;
#[path = "golden_parity/specimens_rich.rs"]
mod specimens_rich;
#[path = "golden_parity/state.rs"]
mod state;
#[path = "golden_parity/tests.rs"]
mod tests;

#[test]
fn golden_catalog_covers_all_51_canonical_components() {
    tests::golden_catalog_covers_all_51_canonical_components();
}

#[test]
fn tokens_match_web_css_for_all_ten_themes() {
    css_parity::tokens_match_web_css_for_all_ten_themes();
}

#[test]
#[ignore = "generator: writes raw PNGs to /tmp/opencode/golden/raw + theme overlays; run scripts/golden_parity.py build afterwards"]
fn generate_goldens() {
    tests::generate_goldens();
}

#[test]
fn golden_parity_gate() {
    tests::golden_parity_gate();
}
