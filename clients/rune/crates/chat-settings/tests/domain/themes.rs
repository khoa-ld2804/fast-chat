//! Theme token and appearance option coverage.

use super::*;

fn token_is_visible(color: rune::Color) -> bool {
    color.a > 0.0
}

#[test]
fn all_ten_themes_resolve_complete_tokens() {
    assert_eq!(THEMES.len(), 10);
    let ids: Vec<&str> = THEMES.iter().map(|theme| theme.id).collect();
    assert_eq!(
        ids,
        vec![
            "discord-dark",
            "discord-light",
            "slack-dark",
            "slack-light",
            "linear-dark",
            "linear-light",
            "mono-dark",
            "mono-light",
            "notebook-dark",
            "notebook-light",
        ]
    );
    assert_eq!(
        THEMES.iter().map(|theme| theme.name).collect::<Vec<_>>(),
        vec![
            "Discord Dark",
            "Discord Light",
            "Slack Dark",
            "Slack Light",
            "Linear Dark",
            "Linear Light",
            "Mono Dark",
            "Mono Light",
            "Notebook Dark",
            "Notebook Light",
        ]
    );
    assert_eq!(PaletteId::ALL.len(), 5);
    assert_eq!(PALETTE_OPTIONS.len(), 5);
    for palette in PaletteId::ALL {
        assert_eq!(PaletteId::from_id(palette.id()), Some(palette));
        assert_eq!(PaletteId::from_ui(palette.to_ui()), palette);
        for mode in EffectiveTheme::ALL {
            let opt = PALETTE_OPTIONS
                .iter()
                .find(|opt| opt.id == palette)
                .unwrap();
            assert_eq!(opt.label, palette.label());
            assert_eq!(opt.blurb, palette.blurb());
            let sw = opt.swatches(mode);
            assert_eq!(sw, palette.swatches(mode));
            for value in [sw.background, sw.surface, sw.accent, sw.text] {
                assert!(value.starts_with('#') && value.len() == 7, "{value}");
            }
        }
    }

    let mut seen: Vec<ChatTokens> = Vec::new();
    for theme in THEMES {
        let tokens = theme.tokens();
        assert_eq!(tokens.dark, theme.mode.is_dark());
        assert_eq!(theme.mode_label(), theme.mode.label());
        assert_eq!(theme_by_id(theme.id), Some(&theme));
        assert_eq!(theme_for(theme.palette, theme.mode), &theme);
        assert!(theme.name.starts_with(theme.palette.label()));
        // Every semantic token is opaque and populated.
        for color in [
            tokens.surface_0,
            tokens.surface_1,
            tokens.surface_2,
            tokens.surface_3,
            tokens.surface_inset,
            tokens.border_subtle,
            tokens.border_strong,
            tokens.text_primary,
            tokens.text_secondary,
            tokens.text_tertiary,
            tokens.text_on_accent,
            tokens.accent,
            tokens.accent_hover,
            tokens.accent_soft,
            tokens.accent_border,
            tokens.accent_text,
            tokens.accent_2,
            tokens.success,
            tokens.warning,
            tokens.danger,
            tokens.danger_soft,
            tokens.bubble_mine_bg,
            tokens.bubble_mine_fg,
            tokens.bubble_other_bg,
            tokens.bubble_other_fg,
            tokens.focus_ring,
        ] {
            assert!(
                token_is_visible(color),
                "{} has transparent token",
                theme.id
            );
        }
        assert_ne!(tokens.surface_0, tokens.text_primary);
        assert_ne!(tokens.bubble_mine_bg, tokens.bubble_mine_fg);
        assert_ne!(tokens.bubble_other_bg, tokens.bubble_other_fg);
        assert!(
            !seen.contains(&tokens),
            "{} duplicates another theme token set",
            theme.id
        );
        seen.push(tokens);
    }

    // System mode resolves through the host appearance.
    assert_eq!(
        resolve_tokens(PaletteId::Notebook, ThemeMode::System, false),
        theme_for(PaletteId::Notebook, EffectiveTheme::Light).tokens()
    );
    assert_eq!(
        resolve_tokens(PaletteId::Notebook, ThemeMode::System, true),
        theme_for(PaletteId::Notebook, EffectiveTheme::Dark).tokens()
    );
    assert_eq!(
        resolve_theme(PaletteId::Discord, ThemeMode::System, true).id,
        "discord-dark"
    );
    assert_eq!(ThemeMode::default(), ThemeMode::Light);
    assert_eq!(PaletteId::default(), PaletteId::Notebook);
}

#[test]
fn appearance_options_match_web_labels_and_bounds() {
    assert_eq!(RadiusId::ALL.len(), 3);
    assert_eq!(RADIUS_OPTIONS[0].id, RadiusId::Sharp);
    assert_eq!(RADIUS_OPTIONS[1].label, "Soft");
    assert_eq!(RADIUS_OPTIONS[2].label, "Round");
    assert_eq!(BubbleStyleId::ALL.len(), 4);
    assert_eq!(BUBBLE_STYLE_OPTIONS[3].label, "No bubbles");
    assert_eq!(MessageLayoutId::ALL.len(), 2);
    assert_eq!(MessageLayoutId::Teams.wire_id(), None);
    assert_eq!(MessageLayoutId::Bubbles.wire_id(), Some("bubbles"));
    assert_eq!(SendModeId::ALL.len(), 2);
    assert_eq!(FONT_SIZE_MESSAGE.min, 8.0);
    assert_eq!(FONT_SIZE_MESSAGE.max, 36.0);
    assert_eq!(FONT_SIZE_UI.min, 6.0);
    assert_eq!(FONT_SIZE_UI.max, 40.0);
    assert_eq!(TEXT_DENSITY.min, 50);
    assert_eq!(TEXT_DENSITY.max, 200);
    assert_eq!(normalize_text_density(10.0), 50);
    assert_eq!(normalize_text_density(999.0), 200);
    assert_eq!(normalize_range(13.54, 8.0, 36.0, 0.1, 13.5), 13.5);
    assert_eq!(density_id_for(90), DensityId::Compact);
    assert_eq!(density_id_for(100), DensityId::Comfortable);
    assert_eq!(density_id_for(112), DensityId::Roomy);
    assert_eq!(ui_font_scale(13.5), 1.0);
    assert_eq!(density_scale(100), 1.0);
}
