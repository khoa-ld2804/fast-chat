//! Headless gallery for the token-driven Rune component kit.
//!
//! Renders the full component/variant matrix on Notebook tokens with the
//! approved product fonts (Caveat / Patrick Hand / Geist Mono) at desktop and
//! mobile widths, checks layout bounds, sibling overlaps and Rune's horizontal
//! overflow diagnostics, and writes deterministic PNG snapshots under
//! `/tmp/opencode/rune-kit/`.

#[path = "kit_gallery/render.rs"]
mod render;
#[path = "kit_gallery/support.rs"]
mod support;
#[path = "kit_gallery/view.rs"]
mod view;
#[path = "kit_gallery/view_chat.rs"]
mod view_chat;
#[path = "kit_gallery/view_composites.rs"]
mod view_composites;
#[path = "kit_gallery/view_composites_forum.rs"]
mod view_composites_forum;
#[path = "kit_gallery/view_composites_rich.rs"]
mod view_composites_rich;
#[path = "kit_gallery/view_controls.rs"]
mod view_controls;
#[path = "kit_gallery/view_forms.rs"]
mod view_forms;
#[path = "kit_gallery/view_nav.rs"]
mod view_nav;
#[path = "kit_gallery/view_notices.rs"]
mod view_notices;
#[path = "kit_gallery/view_overlays.rs"]
mod view_overlays;

use chat_ui::theme::scale;

use render::check_gallery;
use support::FONTS;

#[test]
fn gallery_desktop_notebook_light_renders_all_components_without_clipping() {
    let _fonts = rune::text::with_fonts(FONTS, ("Geist", "Geist Mono"));
    let _ = scale::FONT_UI;
    check_gallery(
        false,
        false,
        1280.0,
        8200.0,
        Some("/tmp/opencode/rune-kit/kit-gallery.png"),
    );
}

#[test]
fn gallery_mobile_notebook_light_renders_all_components_without_clipping() {
    let _fonts = rune::text::with_fonts(FONTS, ("Geist", "Geist Mono"));
    check_gallery(
        true,
        false,
        390.0,
        14500.0,
        Some("/tmp/opencode/rune-kit/kit-gallery-mobile.png"),
    );
}

#[test]
fn gallery_desktop_notebook_dark_renders_all_components_without_clipping() {
    let _fonts = rune::text::with_fonts(FONTS, ("Geist", "Geist Mono"));
    check_gallery(
        false,
        true,
        1280.0,
        8200.0,
        Some("/tmp/opencode/rune-kit/kit-gallery-dark.png"),
    );
}

#[test]
fn gallery_mobile_notebook_dark_renders_all_components_without_clipping() {
    let _fonts = rune::text::with_fonts(FONTS, ("Geist", "Geist Mono"));
    check_gallery(
        true,
        true,
        390.0,
        14500.0,
        Some("/tmp/opencode/rune-kit/kit-gallery-mobile-dark.png"),
    );
}
