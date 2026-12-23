//! Rune-vs-web CSS token parity checks and CSS parsing helpers.

use chat_ui::theme::{ChatTokens, Palette, ThemeMode};

pub(super) fn tokens_match_web_css_for_all_ten_themes() {
    let palettes = include_str!("../../../../../web/src/styles/palettes.css");
    let notebook = include_str!("../../../../../web/src/styles/notebook.css");
    let blocks = parse_css_blocks(&format!("{palettes}\n{notebook}"));
    let lookup = |selector: &str| -> &Vec<(String, String)> {
        &blocks
            .iter()
            .find(|(sel, _)| sel == selector)
            .unwrap_or_else(|| panic!("missing CSS theme block: {selector}"))
            .1
    };
    let selectors: [(Palette, bool, &str); 10] = [
        (Palette::Discord, true, r#":root, html.dark, html.dark[data-palette="discord"]"#),
        (Palette::Discord, false, r#"html[data-palette="discord"]:not(.dark)"#),
        (Palette::Slack, true, r#"html.dark[data-palette="slack"]"#),
        (Palette::Slack, false, r#"html[data-palette="slack"]:not(.dark)"#),
        (Palette::Linear, true, r#"html.dark[data-palette="linear"]"#),
        (Palette::Linear, false, r#"html[data-palette="linear"]:not(.dark)"#),
        (Palette::Mono, true, r#"html.dark[data-palette="mono"]"#),
        (Palette::Mono, false, r#"html[data-palette="mono"]:not(.dark)"#),
        (Palette::Notebook, true, r#"html.dark[data-palette="notebook"]"#),
        (Palette::Notebook, false, r#"html[data-palette="notebook"]:not(.dark)"#),
    ];
    let mut checked = 0usize;
    for (palette, dark, selector) in selectors {
        let css = lookup(selector);
        let t = ChatTokens::resolve(
            palette,
            if dark { ThemeMode::Dark } else { ThemeMode::Light },
            false,
        );
        assert_eq!(t.dark, dark, "{selector}: dark flag");
        assert_eq!(
            t.handdrawn,
            palette == Palette::Notebook,
            "{selector}: handdrawn flag"
        );
        let mut vars = std::collections::BTreeMap::new();
        for (name, value) in css {
            vars.insert(name.as_str(), value.as_str());
        }
        for (css_var, rune_hex) in token_pairs(&t) {
            let css_value = vars
                .get(css_var)
                .unwrap_or_else(|| panic!("{selector}: missing CSS var {css_var}"));
            let hex = rune_hex.to_ascii_lowercase();
            let hex = &hex[..7];
            assert_eq!(
                hex,
                css_value.to_ascii_lowercase(),
                "{selector}: {css_var} mismatch (Rune {hex} vs web {css_value})"
            );
            checked += 1;
        }
    }
    assert_eq!(checked, 260, "10 themes x 26 semantic color tokens");
}

fn token_pairs(t: &ChatTokens) -> Vec<(&'static str, String)> {
    vec![
        ("--surface-0", t.surface_0.hex()),
        ("--surface-1", t.surface_1.hex()),
        ("--surface-2", t.surface_2.hex()),
        ("--surface-3", t.surface_3.hex()),
        ("--surface-inset", t.surface_inset.hex()),
        ("--border-subtle", t.border_subtle.hex()),
        ("--border-strong", t.border_strong.hex()),
        ("--text-primary", t.text_primary.hex()),
        ("--text-secondary", t.text_secondary.hex()),
        ("--text-tertiary", t.text_tertiary.hex()),
        ("--text-on-accent", t.text_on_accent.hex()),
        ("--accent", t.accent.hex()),
        ("--accent-hover", t.accent_hover.hex()),
        ("--accent-soft", t.accent_soft.hex()),
        ("--accent-border", t.accent_border.hex()),
        ("--accent-text", t.accent_text.hex()),
        ("--accent-2", t.accent_2.hex()),
        ("--success", t.success.hex()),
        ("--warning", t.warning.hex()),
        ("--danger", t.danger.hex()),
        ("--danger-soft", t.danger_soft.hex()),
        ("--bubble-mine-bg", t.bubble_mine_bg.hex()),
        ("--bubble-mine-fg", t.bubble_mine_fg.hex()),
        ("--bubble-other-bg", t.bubble_other_bg.hex()),
        ("--bubble-other-fg", t.bubble_other_fg.hex()),
        ("--focus-ring", t.focus_ring.hex()),
    ]
}

fn parse_css_blocks(css: &str) -> Vec<(String, Vec<(String, String)>)> {
    // Strip comments.
    let mut stripped = String::with_capacity(css.len());
    let bytes = css.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if i + 1 < bytes.len() && bytes[i] == b'/' && bytes[i + 1] == b'*' {
            i += 2;
            while i + 1 < bytes.len() && !(bytes[i] == b'*' && bytes[i + 1] == b'/') {
                i += 1;
            }
            i += 2;
        } else {
            stripped.push(bytes[i] as char);
            i += 1;
        }
    }
    let mut out = Vec::new();
    let mut rest = stripped.as_str();
    while let Some(open) = rest.find('{') {
        let selector = rest[..open]
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ");
        let after = &rest[open + 1..];
        let Some(close) = find_matching_brace(after) else {
            break;
        };
        let body = &after[..close];
        let mut decls = Vec::new();
        for decl in body.split(';') {
            if let Some((name, value)) = decl.split_once(':') {
                let name = name.trim();
                if name.starts_with("--") {
                    decls.push((name.to_string(), value.trim().to_string()));
                }
            }
        }
        if !decls.is_empty() {
            out.push((selector, decls));
        }
        rest = &after[close + 1..];
    }
    out
}

fn find_matching_brace(s: &str) -> Option<usize> {
    let mut depth = 0usize;
    for (i, b) in s.bytes().enumerate() {
        match b {
            b'{' => depth += 1,
            b'}' => {
                if depth == 0 {
                    return Some(i);
                }
                depth -= 1;
            }
            _ => {}
        }
    }
    None
}

