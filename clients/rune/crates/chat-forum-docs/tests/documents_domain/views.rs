use super::*;

#[test]
fn markdown_preview_editor_and_safe_links() {
    let doc = parse_markdown("[ok](https://example.com) [bad](javascript:alert(1)) **bold**");
    match &doc.blocks[0] {
        Block::Paragraph { inlines } => {
            assert!(inlines.iter().any(|i| matches!(
                i,
                Inline::Link {
                    safety: LinkSafety::Secure,
                    ..
                }
            )));
            assert!(!inlines.iter().any(|i| matches!(
                i,
                Inline::Link {
                    safety: LinkSafety::Insecure,
                    ..
                }
            )));
        }
        other => panic!("unexpected block: {other:?}"),
    }
    assert!(matches!(
        classify_link("http://example.com"),
        LinkClassification::Link {
            safety: LinkSafety::Insecure,
            ..
        }
    ));
    assert_eq!(
        escape_markdown("<script>*</script>"),
        "\\<script\\>\\*\\</script\\>"
    );

    let formatted = apply_markdown_format("hello", 0, 5, MarkdownFormatAction::Bold);
    assert_eq!(formatted.value, "**hello**");
    assert_eq!(
        format_shortcut_for(true, false, false, false, "e"),
        Some(MarkdownFormatAction::InlineCode)
    );

    use chat_ui::theme::{ChatTokens, Palette, ThemeMode};
    let t = ChatTokens::resolve(Palette::Notebook, ThemeMode::Light, false);
    let el = render_markdown(
        &t,
        "# Title\n\n- one\n- **two**\n\n> quote\n\n```rust\nfn main() {}\n```\n\n[bad](data:text/html,x)",
        MarkdownDensity::Page,
    );
    let _ = el;
    let _ = render_markdown(&t, "", MarkdownDensity::Compact);
}

#[test]
fn documents_views_smoke_desktop_and_mobile() {
    use chat_forum_docs::documents::{DocumentHost, view};
    use chat_ui::theme::{ChatTokens, Palette, ThemeMode};

    let mut ws = DocumentWorkspace::new("doc-1");
    ws.tree = DocumentTree::from_rooms(&[chat_forum_docs::proto::Room {
        id: "doc-1".into(),
        kind: chat_forum_docs::proto::RoomKind::Document as i32,
        name: "Spec".into(),
        ..Default::default()
    }]);
    ws.tree.select("doc-1");
    ws.document
        .apply_loaded(record("doc-1", "Spec", "# Hello\n\nWorld", 2));
    let t = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, false);
    let _ = view(&ws, &t, false);
    let _ = view(&ws, &t, true);
    // Compact document page attaches native Rune help to the back icon button.
    use rune::{Cx, El, Env, Runtime};
    fn compact_doc(state: &DocumentWorkspace, cx: &mut Cx<DocumentWorkspace>) -> El {
        let t = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, cx.system_dark());
        view(state, &t, true)
    }
    let mut rt = Runtime::new(ws.clone(), compact_doc, (390.0, 844.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let help = rt
        .elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some("document-back"))
        .and_then(|element| element.help);
    assert_eq!(
        help.as_deref(),
        Some(chat_forum_docs::i18n::t("documents.backToDocuments").as_str())
    );
    let mut ws = ws;
    ws.document.set_mode(DocumentMode::Edit);
    let _ = view(&ws, &t, false);
    ws.document.set_mode(DocumentMode::Preview);
    let _ = view(&ws, &t, true);
    let _ = ws.document();
    let _ = DocumentInitOptions::default();
}
