use super::*;
use chat_ui::theme::{ChatTokens, Palette, ThemeMode};
use rune::El;

#[test]
fn parser_blocks_and_inlines() {
    let doc = parse_markdown(
        "# Title\n\nHello **bold** *em* `code` ~~gone~~ and :smile:.\n\n- one\n- two\n\n> quote\n\n```rust\nfn main() {}\n```",
    );
    assert!(matches!(&doc.blocks[0], Block::Heading { level: 1, .. }));
    match &doc.blocks[1] {
        Block::Paragraph { inlines } => {
            assert!(inlines.iter().any(|i| matches!(i, Inline::Strong(_))));
            assert!(inlines.iter().any(|i| matches!(i, Inline::Emphasis(_))));
            assert!(inlines.iter().any(|i| matches!(i, Inline::Code(_))));
            assert!(
                inlines
                    .iter()
                    .any(|i| matches!(i, Inline::Strikethrough(_)))
            );
            assert!(inlines.iter().any(|i| matches!(i, Inline::Emoji { .. })));
        }
        other => panic!("expected paragraph, got {other:?}"),
    }
    assert!(
        matches!(&doc.blocks[2], Block::List { ordered: false, items, .. } if items.len() == 2)
    );
    assert!(matches!(&doc.blocks[3], Block::Blockquote { .. }));
    assert!(matches!(&doc.blocks[4], Block::Code { lang: Some(lang), .. } if lang == "rust"));
}

#[test]
fn unsafe_links_blocked_and_escaped() {
    assert!(matches!(
        classify_link("javascript:alert(1)"),
        LinkClassification::Blocked {
            reason: "unsupported_scheme"
        }
    ));
    assert!(matches!(
        classify_link("//evil.example"),
        LinkClassification::Blocked {
            reason: "protocol_relative"
        }
    ));
    assert!(matches!(
        classify_link("https://user:pass@example.com"),
        LinkClassification::Blocked {
            reason: "embedded_credentials"
        }
    ));
    assert!(matches!(
        classify_link("https://example.com/a"),
        LinkClassification::Link {
            safety: LinkSafety::Secure,
            ..
        }
    ));
    assert!(matches!(
        classify_link("www.example.com"),
        LinkClassification::Link {
            safety: LinkSafety::Secure,
            ..
        }
    ));
    assert!(matches!(
        classify_link("http://example.com"),
        LinkClassification::Link {
            safety: LinkSafety::Insecure,
            ..
        }
    ));

    let doc = parse_markdown("[click](javascript:alert(1)) <script>alert(1)</script>");
    match &doc.blocks[0] {
        Block::Paragraph { inlines } => {
            assert!(!inlines.iter().any(|i| matches!(i, Inline::Link { .. })));
            assert!(inline_plain_text(inlines).contains("[click](javascript:alert(1))"));
            assert!(inline_plain_text(inlines).contains("<script>alert(1)</script>"));
        }
        other => panic!("expected paragraph, got {other:?}"),
    }
    let safe = parse_markdown("[site](https://example.com/docs)");
    match &safe.blocks[0] {
        Block::Paragraph { inlines } => {
            assert!(inlines.iter().any(|i| matches!(
                i,
                Inline::Link {
                    safety: LinkSafety::Secure,
                    ..
                }
            )));
        }
        other => panic!("expected paragraph, got {other:?}"),
    }
}

#[test]
fn markdown_backslash_escapes_and_plain_text() {
    let doc = parse_markdown(r"\*not em\* \[literal\]");
    match &doc.blocks[0] {
        Block::Paragraph { inlines } => {
            assert!(
                inlines
                    .iter()
                    .all(|i| !matches!(i, Inline::Emphasis(_) | Inline::Link { .. }))
            );
            assert_eq!(inline_plain_text(inlines), "*not em* [literal]");
        }
        other => panic!("expected paragraph, got {other:?}"),
    }
    assert_eq!(escape_markdown("*_`[]"), r"\*\_\`\[\]");
    assert_eq!(
        plain_text(&parse_markdown("Hello **world**")),
        "Hello world"
    );
}

#[test]
fn classify_link_accepts_bracketed_ipv6_literals() {
    assert_eq!(
        classify_link("https://[::1]/docs?q=1#top"),
        LinkClassification::Link {
            href: "https://[::1]/docs?q=1#top".into(),
            safety: LinkSafety::Secure,
        }
    );
    assert_eq!(
        classify_link("http://[2001:db8::1]:8080/old"),
        LinkClassification::Link {
            href: "http://[2001:db8::1]:8080/old".into(),
            safety: LinkSafety::Insecure,
        }
    );
    assert_eq!(
        classify_link("<https://[2001:db8:0:0:0:0:0:1]>"),
        LinkClassification::Link {
            href: "https://[2001:db8:0:0:0:0:0:1]".into(),
            safety: LinkSafety::Secure,
        }
    );
    for blocked in [
        "https://[::1/",
        "https://[gg::1]/",
        "https://[::1]junk/",
        "https://[::1]:99999/",
        "https://user@[::1]/",
        "https://[::1]@example.com/",
    ] {
        assert!(
            matches!(classify_link(blocked), LinkClassification::Blocked { .. }),
            "{blocked:?} should be blocked"
        );
    }
    let doc = parse_markdown("[v6](http://[::1]:8080/x)");
    match &doc.blocks[0] {
        Block::Paragraph { inlines } => assert!(inlines.iter().any(|i| matches!(
            i,
            Inline::Link {
                href,
                safety: LinkSafety::Insecure,
                ..
            } if href == "http://[::1]:8080/x"
        ))),
        other => panic!("expected paragraph, got {other:?}"),
    }
}

#[test]
fn cjk_and_emoji_never_panic_on_block_boundaries() {
    let tokens = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, false);
    let samples = [
        "  ```\n 日\n  ```",
        "   ```\n 日\n   ```",
        "  ```\n 😀\n  ```",
        "   ~~~\n 本😀\n   ~~~",
        "- a\n  日本語",
        "  - a\n    日本😀",
        "1. 項目\n   😀つづき",
        "> 引用\n> 日本語\n>> 😀",
        "- a\n日本",
        "[リンク](https://例え.jp/😀) www.日本",
        "aéé",
        "😀aé",
        "",
    ];
    for sample in samples {
        let doc = parse_markdown(sample);
        let _ = plain_text(&doc);
        let _ = render_markdown(&tokens, sample, MarkdownDensity::Compact);
    }
    assert!(matches!(
        classify_link("aéé"),
        LinkClassification::Blocked { .. }
    ));
    // Every char-boundary prefix of a multi-byte source must parse/render.
    let source = "  ```\n 日😀\n  ```\n- 項目\n  日本語\n[リンク](https://例え.jp/😀) www.éé :smile: `コード` **太字**\n> 引用\n> 😀";
    for (end, _) in source.char_indices() {
        let prefix = &source[..end];
        let doc = parse_markdown(prefix);
        let _ = plain_text(&doc);
        let _ = render_markdown(&tokens, prefix, MarkdownDensity::Compact);
        let _ = classify_link(prefix);
    }
}

#[test]
fn fuzz_like_loop_handles_mixed_multibyte_markdown() {
    let tokens = ChatTokens::resolve(Palette::Notebook, ThemeMode::Light, false);
    const PIECES: &[&str] = &[
        " ",
        "  ",
        "   ",
        "\n",
        "\t",
        "a",
        "é",
        "éé",
        "日",
        "本語",
        "😀",
        "🎉",
        "```",
        "~~~",
        "- ",
        "+ ",
        "1. ",
        "> ",
        ">",
        ">>",
        "# ",
        "---",
        "*",
        "**",
        "_",
        "__",
        "~~",
        "`",
        "\\",
        "[",
        "]",
        "(",
        ")",
        "://",
        "https://",
        "http://",
        "www.",
        "javascript:",
        "::",
        ":smile:",
        ":no:",
        "@日本",
        "#一般",
        "<",
        ">",
        "[x](https://example.com/😀)",
        "[bad](javascript:alert(1))",
    ];
    let mut seed = 0x9e37_79b9_7f4a_7c15u64;
    for _ in 0..240 {
        seed = seed
            .wrapping_mul(6364136223846793005)
            .wrapping_add(1442695040888963407);
        let count = (seed as usize >> 33) % 24;
        let mut source = String::new();
        for _ in 0..count {
            seed = seed
                .wrapping_mul(6364136223846793005)
                .wrapping_add(1442695040888963407);
            source.push_str(PIECES[(seed as usize >> 33) % PIECES.len()]);
        }
        let doc = parse_markdown(&source);
        let _ = plain_text(&doc);
        let _ = inline_plain_text(&[Inline::Text(source.clone())]);
        let _ = render_markdown(&tokens, &source, MarkdownDensity::Compact);
        let _ = classify_link(&source);
    }
    // Also truncate byte-wise only at valid boundaries across every prefix length.
    for end in 0..=120 {
        let mut source = String::new();
        for i in 0..end {
            source.push_str(PIECES[i % PIECES.len()]);
        }
        let _ = parse_markdown(&source);
    }
}

#[test]
fn deeply_nested_blockquotes_are_capped_and_keep_text() {
    let tokens = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, false);
    let source = format!("{} deep-marker 😀", ">".repeat(20_000));
    let doc = parse_markdown(&source);
    let mut depth = 0usize;
    let mut blocks = &doc.blocks;
    while let Some(Block::Blockquote { blocks: inner }) = blocks.first() {
        depth += 1;
        blocks = inner;
        assert!(depth <= MAX_BLOCK_DEPTH + 1, "recursion must be capped");
    }
    assert_eq!(depth, MAX_BLOCK_DEPTH);
    assert!(plain_text(&doc).contains("deep-marker 😀"));
    let _ = render_markdown(&tokens, &source, MarkdownDensity::Page);
}

#[test]
fn document_sized_input_is_not_silently_truncated() {
    let body = format!(
        "{}\n\n## 末尾\n\n[last](https://example.com/end)",
        "日".repeat(30_000)
    );
    assert!(body.len() > MAX_MARKDOWN_INPUT && body.len() <= 100_000);
    let doc = parse_markdown(&body);
    let text = plain_text(&doc);
    assert!(text.contains("末尾"), "tail heading must survive parsing");
    assert!(
        doc.blocks
            .iter()
            .any(|b| matches!(b, Block::Heading { .. })),
        "heading after 20k chars must exist"
    );
    assert!(
        text.contains("[last](https://example.com/end)") || text.contains("last"),
        "tail link must survive parsing"
    );
    let tokens = ChatTokens::resolve(Palette::Notebook, ThemeMode::Light, false);
    let _ = render_markdown(&tokens, &body, MarkdownDensity::Page);
}

#[derive(Default)]
struct LinkProbe {
    insecure_confirmed: bool,
    opened: Vec<(String, LinkSafety)>,
    pending: Vec<(String, LinkSafety)>,
}

const LINK_PROBE_SOURCE: &str = "[secure](https://example.com/docs) [insecure](http://example.com/old) [blocked](javascript:alert(1))";

fn link_probe_view(_state: &LinkProbe, _cx: &mut rune::Cx<LinkProbe>) -> El {
    let tokens = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, false);
    render_markdown_with_links(
        &tokens,
        LINK_PROBE_SOURCE,
        MarkdownDensity::Page,
        |s: &mut LinkProbe, href, safety, tx| {
            if safety == LinkSafety::Insecure && !s.insecure_confirmed {
                s.pending.push((href.to_owned(), safety));
                return;
            }
            if tx.open_url(href).is_ok() {
                s.opened.push((href.to_owned(), safety));
            }
        },
    )
}

fn inert_link_view(_state: &LinkProbe, _cx: &mut rune::Cx<LinkProbe>) -> El {
    let tokens = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, false);
    render_markdown(&tokens, LINK_PROBE_SOURCE, MarkdownDensity::Page)
}

fn has_role_name(rt: &rune::Runtime<LinkProbe>, role: rune::a11y::Role, name: &str) -> bool {
    rt.accessibility_tree()
        .nodes
        .iter()
        .any(|(_, node)| node.role() == role && node.label() == Some(name))
}

#[test]
fn actionable_links_open_validated_targets_and_flag_insecure() {
    let mut rt = rune::Runtime::new(
        LinkProbe::default(),
        link_probe_view,
        (640.0, 480.0),
        rune::Env::new(true, 1.0),
    );
    rt.frame(0.0);
    assert!(has_role_name(
        &rt,
        rune::a11y::Role::Link,
        "secure (opens in a new tab)"
    ));
    assert!(has_role_name(
        &rt,
        rune::a11y::Role::Link,
        "insecure (not secure link, opens in a new tab)"
    ));
    assert!(
        !rt.accessibility_tree().nodes.iter().any(|(_, node)| {
            node.role() == rune::a11y::Role::Link
                && node.label().is_some_and(|label| label.contains("blocked"))
        }),
        "blocked schemes must not expose link semantics"
    );
    rt.click_by_role("link", "secure (opens in a new tab)");
    rt.frame(0.0);
    assert_eq!(rt.take_url_requests(), vec!["https://example.com/docs"]);
    assert_eq!(
        rt.state.opened,
        vec![("https://example.com/docs".to_owned(), LinkSafety::Secure)]
    );
    assert!(rt.state.pending.is_empty());
    // Insecure http waits for explicit confirmation.
    rt.click_by_role("link", "insecure (not secure link, opens in a new tab)");
    rt.frame(0.0);
    assert!(rt.take_url_requests().is_empty());
    assert_eq!(
        rt.state.pending,
        vec![("http://example.com/old".to_owned(), LinkSafety::Insecure)]
    );
    rt.state.insecure_confirmed = true;
    rt.frame(0.0);
    rt.click_by_role("link", "insecure (not secure link, opens in a new tab)");
    rt.frame(0.0);
    assert_eq!(rt.take_url_requests(), vec!["http://example.com/old"]);
    assert_eq!(
        rt.state.opened,
        vec![
            ("https://example.com/docs".to_owned(), LinkSafety::Secure),
            ("http://example.com/old".to_owned(), LinkSafety::Insecure),
        ]
    );
}

#[test]
fn inert_markdown_preview_does_not_expose_fake_link_controls() {
    let mut rt = rune::Runtime::new(
        LinkProbe::default(),
        inert_link_view,
        (640.0, 480.0),
        rune::Env::new(true, 1.0),
    );
    rt.frame(0.0);
    assert!(
        !rt.accessibility_tree()
            .nodes
            .iter()
            .any(|(_, node)| node.role() == rune::a11y::Role::Link),
        "inert render_markdown must not mark labels as link controls"
    );
}
