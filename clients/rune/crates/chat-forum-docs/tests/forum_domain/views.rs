use super::*;

#[test]
fn forum_and_workspace_views_build_for_desktop_and_mobile() {
    use chat_forum_docs::{ForumDocsState, ForumDocsTab, view, view_forum};
    use chat_ui::theme::{ChatTokens, Palette, ThemeMode};

    let mut s = state();
    s.apply_posts_page(
        vec![ForumPost::from(proto_post("p1", 4, 1))],
        Some("cur".into()),
        true,
    );
    s.apply_comments_page("p1", None, vec![comment("c1", "r1", "p1", None, 1)], None);
    s.new_post_title.text = "Draft".into();
    s.new_post_body.text = "Body".into();
    s.dispatch(ForumAction::SelectPost(Some("p1".into())));
    s.dispatch(ForumAction::ToggleReplyTarget("p1".into()));

    let t = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, false);
    let _ = view_forum(&s, &t, false);
    let _ = view_forum(&s, &t, true);

    // Compact post detail attaches native Rune help to the back icon button.
    use rune::{Cx, El, Env, Runtime};
    fn compact_forum(state: &ForumState, cx: &mut Cx<ForumState>) -> El {
        let t = ChatTokens::resolve(Palette::Discord, ThemeMode::Dark, cx.system_dark());
        view_forum(state, &t, true)
    }
    let mut rt = Runtime::new(
        s.clone(),
        compact_forum,
        (390.0, 844.0),
        Env::new(true, 1.0),
    );
    rt.frame(0.0);
    assert!(rt.find("forum-back").is_some());
    let help = rt
        .elements()
        .into_iter()
        .find(|element| element.key.as_deref() == Some("forum-back"))
        .and_then(|element| element.help);
    assert_eq!(
        help.as_deref(),
        Some(chat_forum_docs::i18n::t("forum.backToFeed").as_str())
    );

    let mut workspace = ForumDocsState::new("forum-1", "doc-1");
    workspace.forum = s;
    workspace.select_tab(ForumDocsTab::Forum);
    let _ = view(&workspace, &t, false);
    workspace.select_tab(ForumDocsTab::Documents);
    let _ = view(&workspace, &t, true);
}
