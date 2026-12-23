use rune::Color;

use super::*;

/// WCAG relative luminance for linear-sRGB Rune colors.
fn luminance(color: Color) -> f32 {
    0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b
}

fn contrast(a: Color, b: Color) -> f32 {
    let (la, lb) = (luminance(a), luminance(b));
    (la.max(lb) + 0.05) / (la.min(lb) + 0.05)
}

#[test]
fn discord_dark_matches_web_tokens() {
    let t = ChatTokens::for_appearance(Palette::Discord, true);
    assert_eq!(t.surface_0, rune::hex("#141821").unwrap());
    assert_eq!(t.accent, rune::hex("#5662F0").unwrap());
    assert_eq!(t.text_primary, rune::hex("#F4F6FC").unwrap());
    assert!(t.dark);
    let light = ChatTokens::for_appearance(Palette::Discord, false);
    assert_eq!(light.accent, rune::hex("#4653E0").unwrap());
    assert!(!light.dark);
}

#[test]
fn mode_resolution_follows_system_and_palette_ids_decode() {
    assert!(ThemeMode::System.resolve(true));
    assert!(!ThemeMode::System.resolve(false));
    assert!(ThemeMode::Dark.resolve(false));
    assert!(!ThemeMode::Light.resolve(true));
    for palette in Palette::ALL {
        assert_eq!(Palette::from_id(palette.id()), palette);
        let light = ChatTokens::resolve(palette, ThemeMode::Light, true);
        let dark = ChatTokens::resolve(palette, ThemeMode::Dark, false);
        assert!(!light.dark && dark.dark);
    }
    assert_eq!(Palette::from_id("missing"), Palette::Notebook);
}

#[test]
fn primary_text_and_bubbles_meet_wcag_aa_across_all_palettes() {
    for palette in Palette::ALL {
        for dark in [false, true] {
            let t = ChatTokens::for_appearance(palette, dark);
            let label = format!("{} dark={dark}", palette.id());
            assert!(
                contrast(t.text_primary, t.surface_0) >= 4.5,
                "{label}: text_primary on surface_0 contrast {}",
                contrast(t.text_primary, t.surface_0)
            );
            assert!(
                contrast(t.text_secondary, t.surface_0) >= 4.5,
                "{label}: text_secondary on surface_0 contrast {}",
                contrast(t.text_secondary, t.surface_0)
            );
            assert!(
                contrast(t.bubble_mine_fg, t.bubble_mine_bg) >= 4.5,
                "{label}: mine bubble contrast {}",
                contrast(t.bubble_mine_fg, t.bubble_mine_bg)
            );
            assert!(
                contrast(t.bubble_other_fg, t.bubble_other_bg) >= 4.5,
                "{label}: other bubble contrast {}",
                contrast(t.bubble_other_fg, t.bubble_other_bg)
            );
            assert!(
                contrast(t.text_on_accent, t.accent) >= 3.0,
                "{label}: on-accent contrast {}",
                contrast(t.text_on_accent, t.accent)
            );
        }
    }
}
