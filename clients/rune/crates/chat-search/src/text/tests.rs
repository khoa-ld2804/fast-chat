//! Text helper unit tests.

use super::*;

#[test]
fn folds_accents_and_case_roundtrip_offsets() {
    let text = "Café DESIGN";
    assert_eq!(fold_text(text), "cafe design");
    let parts = highlight_parts(text, &["cafe".into(), "design".into()]);
    assert_eq!(
        parts,
        vec![
            HighlightPart {
                text: "Café".into(),
                matched: true
            },
            HighlightPart {
                text: " ".into(),
                matched: false
            },
            HighlightPart {
                text: "DESIGN".into(),
                matched: true
            },
        ]
    );
}

#[test]
fn folds_uppercase_accents_and_precomposed_letters() {
    // Regression: uppercase accented chars used to be re-uppercased
    // (`CAFÉ` -> `cafE`), so lowercase accented queries never matched.
    assert_eq!(fold_text("CAFÉ"), "cafe");
    assert_eq!(fold_text("É"), "e");
    assert_eq!(fold_text("café"), "cafe");
    assert_eq!(fold_text("Ångström"), "angstrom");
    // Non-Latin-1 precomposed diacritics/letters fold via NFD decomposition.
    assert_eq!(fold_text("ŠŻČŘĚ"), "szcre");
    assert_eq!(fold_text("Ł"), "l");
    assert_eq!(fold_text("Žluťoučký kůň"), "zlutoucky kun");
    let parts = highlight_parts("CAFÉ café", &["café".into()]);
    assert_eq!(
        parts,
        vec![
            HighlightPart {
                text: "CAFÉ".into(),
                matched: true
            },
            HighlightPart {
                text: " ".into(),
                matched: false
            },
            HighlightPart {
                text: "café".into(),
                matched: true
            },
        ]
    );
    assert_eq!(
        highlight_ranges("CAFÉ café", &["café".into()]),
        vec![(0, 5), (6, 11)]
    );
    assert!(make_snippet("CAFÉ time", &["café".into()], 220).contains("CAFÉ"));
}

#[test]
fn japanese_snippet_is_rune_safe_and_keeps_match() {
    let long = "日本語の検索テストです。".repeat(80);
    let snippet = make_snippet(&long, &["検索テスト".into()], 220);
    assert!(snippet.contains("検索テスト"));
    assert!(snippet.chars().count() <= 222);
    // Match is near the start of the repeated text, so only the tail is cut.
    assert!(snippet.ends_with('…'));
}

#[test]
fn snippet_short_text_unchanged_and_whitespace_collapsed() {
    assert_eq!(
        make_snippet("  hello\n  world  ", &["hello".into()], 220),
        "hello world"
    );
}

#[test]
fn highlight_never_splits_utf8_boundaries() {
    let parts = highlight_parts("東京カフェ☕カフェ", &["カフェ".into()]);
    let marked: Vec<_> = parts
        .iter()
        .filter(|p| p.matched)
        .map(|p| p.text.as_str())
        .collect();
    assert_eq!(marked, vec!["カフェ", "カフェ"]);
    assert_eq!(parts.concat_text(), "東京カフェ☕カフェ");
}

trait Concat {
    fn concat_text(&self) -> String;
}
impl Concat for Vec<HighlightPart> {
    fn concat_text(&self) -> String {
        self.iter().map(|p| p.text.as_str()).collect()
    }
}

#[test]
fn tokenize_strips_sigils_and_trailing_punctuation() {
    assert_eq!(
        tokenize_query("#design, @Maya \"Tokens\"! design"),
        vec!["design", "maya", "tokens"]
    );
}

#[test]
fn markdown_flattening() {
    assert_eq!(
        plain_text_from_markdown("# Title\n\n- **bold** [link](https://x) ![img](u)\n`code`"),
        "Title bold link img code"
    );
    // Unclosed `<` must not hide the rest of the message from search.
    assert_eq!(
        plain_text_from_markdown("1 < 2 and **bold** stays"),
        "1 < 2 and bold stays"
    );
}

#[test]
fn relative_time_labels() {
    let now = 1_800_000_000_000i64;
    assert_eq!(relative_time_label(None, now), "");
    assert_eq!(relative_time_label(Some(now - 10_000), now), "just now");
    assert_eq!(relative_time_label(Some(now - 120_000), now), "2m ago");
    assert_eq!(
        relative_time_label(Some(now - 3 * 3_600_000), now),
        "3h ago"
    );
    assert_eq!(
        relative_time_label(Some(now - 3 * 86_400_000), now),
        "3d ago"
    );
    assert_eq!(relative_time_label(Some(0), now), "1970-01-01");
}
