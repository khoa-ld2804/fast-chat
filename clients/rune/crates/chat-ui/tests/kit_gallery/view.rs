//! Gallery view assembler: header, ordered sections, and paper background.

use chat_ui::kit::*;
use rune::{Cx, El, col, row, text};

use super::support::GalleryState;
use super::{view_chat, view_composites, view_controls, view_forms, view_nav, view_notices, view_overlays};

pub(super) fn gallery_view(state: &GalleryState, _cx: &mut Cx<GalleryState>) -> El {
    let s = state.style;
    let t = s.tokens();
    let compact = s.is_compact();

    let header = col().key("g-header").w_full().gap(6.0)
        .child(text(format!("CHAT DESIGN SYSTEM · RUNE KIT · NOTEBOOK · {}", if state.dark { "DARK" } else { "LIGHT" })).font(s.mono(10.0, 600.0)).color(t.accent_text))
        .child(text("Web-parity component library".to_string()).font(s.display(if compact { 28.0 } else { 34.0 }, 700.0)).color(t.text_primary).wrap())
        .child(
            text("Token-driven components and variants shared by every native screen, matching the FigCraft component library and web Design Lab: pill controls, standard token radii, solid hairlines, Caveat display, Patrick Hand body and Geist Mono metadata.".to_string())
                .font(s.ui(13.0, 400.0))
                .color(t.text_secondary)
                .wrap(),
        )
        .child(
            row().gap(6.0).flex_wrap()
                .child(status_badge(&s, if state.dark { "Notebook · dark" } else { "Notebook · light" }, Tone::Accent, true))
                .child(badge(&s, "Caveat / Patrick Hand / Geist Mono", Tone::Neutral))
                .child(status_badge(&s, "Standard token radii", Tone::Success, true)),
        );


    let controls_section = view_controls::build(state);
    let notices_section = view_notices::build(state);
    let forms_section = view_forms::build(state);
    let nav_section = view_nav::build(state);
    let chat_section = view_chat::build(state);
    let overlays_section = view_overlays::build(state);
    let parity_section = view_composites::build(state);

    let mut root = col()
        .key("kit-gallery")
        .w_full()
        .h_full()
        .fill(t.surface_0)
        .padding(if compact { 12.0 } else { 40.0 })
        .gap(if compact { 18.0 } else { 32.0 })
        .child(header)
        .child(controls_section)
        .child(notices_section)
        .child(forms_section)
        .child(nav_section)
        .child(chat_section)
        .child(overlays_section)
        .child(parity_section);
    root = t.paper(root);
    root

}
