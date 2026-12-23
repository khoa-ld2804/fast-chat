
#[test]
fn forum_docs_i18n_keys_cover_six_locales_and_interpolate() {
    use chat_forum_docs::i18n::{LanguageId, tr_in};

    const KEYS: &[&str] = &[
        "forum.title",
        "forum.backToFeed",
        "forum.sortBy",
        "forum.insecureOpenLabel",
        "forum.insecureWarning",
        "forum.openAnyway",
        "forum.loadingPosts",
        "forum.emptyBody",
        "forum.loadMorePosts",
        "forum.postButton",
        "forum.postBodyLabel",
        "forum.postBodyPlaceholder",
        "forum.titlePlaceholder",
        "forum.toggleTag",
        "forum.posting",
        "forum.delete",
        "forum.commentAction",
        "forum.viewComments",
        "forum.upvoteScore",
        "forum.downvoteScore",
        "forum.loadMoreComments",
        "forum.commentsNotLoaded",
        "forum.noCommentsStart",
        "forum.continueThread",
        "forum.hideReplies",
        "forum.replyPlaceholder",
        "forum.commentPlaceholder",
        "forum.writeCommentAction",
        "forum.postDeleted",
        "forum.deletedMarker",
        "forum.unknown",
        "forum.postNotFound",
        "forum.postNotFoundBody",
        "forum.cancelReply",
        "forum.error.postTitleTooLong",
        "forum.error.invalidPostTitle",
        "forum.error.postBodyTooLong",
        "forum.error.postBodyInvalid",
        "forum.error.tooManyTags",
        "forum.error.invalidTag",
        "forum.error.commentBodyTooLong",
        "forum.error.commentBodyEmpty",
        "forum.error.commentBodyInvalid",
        "forum.error.maxDepthExceeded",
        "forum.error.postFull",
        "forum.error.deleted",
        "forum.error.notAllowed",
        "forum.error.conflict",
        "forum.error.generic",
        "documents.title",
        "documents.backToDocuments",
        "documents.noDocuments",
        "documents.expandFolder",
        "documents.collapseFolder",
        "documents.folderToggle",
        "documents.outline",
        "documents.newFolder",
        "documents.folderDefault",
        "documents.folderDraftNote",
        "documents.loadingLabel",
        "documents.loading",
        "documents.editDocument",
        "documents.backToEdit",
        "documents.titleLabel",
        "documents.bodyLabel",
        "documents.bodyPlaceholder",
        "documents.discard",
        "documents.keepEditing",
        "documents.reloadAnyway",
        "documents.confirmCancel",
        "documents.confirmReload",
        "documents.linkWarning",
        "documents.readOnly",
        "documents.readOnlyNote",
        "documents.titleCounter",
        "documents.bytesCounter",
        "documents.blankTitle",
        "documents.emptyHintEditable",
        "documents.emptyHintReadOnly",
        "documents.conflictRevision",
        "documents.conflictNoRevision",
        "documents.revision",
        "documents.statusSaving",
        "documents.statusSaved",
        "documents.statusUnsaved",
        "documents.error.titleTooLong",
        "documents.error.titleInvalid",
        "documents.error.bodyTooLong",
        "documents.error.bodyInvalid",
        "documents.error.invalidRevision",
        "documents.error.readOnly",
        "documents.error.notFound",
        "documents.error.generic",
    ];

    for lang in LanguageId::ALL {
        for key in KEYS {
            let value = tr_in(lang, key, &[]);
            assert!(!value.is_empty(), "{lang:?} missing empty {key}");
            assert_ne!(value, *key, "{lang:?} falls back to literal key {key}");
        }
    }
    // Placeholders survive in every locale (no dropped params).
    for lang in LanguageId::ALL {
        assert!(tr_in(lang, "forum.viewComments", &[("count", "7")]).contains('7'));
        assert!(
            tr_in(
                lang,
                "documents.titleCounter",
                &[("count", "3"), ("limit", "160")]
            )
            .contains('3')
        );
        assert!(
            tr_in(
                lang,
                "documents.titleCounter",
                &[("count", "3"), ("limit", "160")]
            )
            .contains("160")
        );
        assert!(tr_in(lang, "documents.conflictRevision", &[("revision", "9")]).contains('9'));
        assert!(
            tr_in(lang, "forum.insecureWarning", &[("url", "http://x.test")])
                .contains("http://x.test")
        );
    }
}

#[test]
fn locale_switching_updates_forum_docs_labels_and_defaults_to_english() {
    use chat_forum_docs::i18n::{LanguageId, language, set_language, t};

    set_language(LanguageId::En);
    assert_eq!(language(), LanguageId::En);
    assert_eq!(t("forum.title"), "Forum");
    assert_eq!(t("documents.statusSaved"), "Saved");

    set_language(LanguageId::Ja);
    assert_eq!(t("forum.title"), "フォーラム");
    assert_eq!(t("documents.title"), "ドキュメント");
    assert_eq!(
        chat_forum_docs::forum::view::forum_error_message(&chat_forum_docs::DomainError::invalid(
            "conflict"
        )),
        t("forum.error.conflict")
    );

    set_language(LanguageId::Zh);
    assert_eq!(t("forum.title"), "论坛");
    set_language(LanguageId::En);
}
