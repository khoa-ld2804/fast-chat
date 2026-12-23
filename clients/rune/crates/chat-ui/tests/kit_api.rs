//! Focused contract tests for the Rune component kit: token-only sources,
//! Notebook variants, typography families and catalog completeness.

use std::collections::BTreeSet;

use chat_ui::kit::{
    AttachmentStatus, AvatarSize, ButtonSize, CATALOG, CATALOG_COUNT, Comment, CommentVariant,
    DocTreeRow, DocTreeVariant, FieldSize, ForumPostCard, ForumPostVariant, IconButtonSize,
    KbdSize, PageHeaderSize, Priority, ProgressBarSize, RichBlock, RichContent, RichInline,
    SegmentedSize, SpinnerSize, Style, SwitchSize, TabsSize, TaskCard, TaskCardVariant,
    ThemeSwatchTile, Tone, Tooltip, TooltipSide, TooltipVariant, VoteRail, VoteState,
    gradient_mark, task_card, theme_swatch_tile,
};
use chat_ui::theme::{ChatTokens, Palette, ThemeMode, scale};
use rune::tok::Family;

#[test]
fn kit_sources_use_tokens_only_no_hardcoded_palette_literals() {
    let dir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("src")
        .join("kit");
    let mut checked = 0;
    for entry in std::fs::read_dir(&dir).expect("kit dir") {
        let path = entry.unwrap().path();
        if path.extension().and_then(|e| e.to_str()) != Some("rs") {
            continue;
        }
        checked += 1;
        let src = std::fs::read_to_string(&path).unwrap();
        let name = path.file_name().unwrap().to_string_lossy().to_string();
        for forbidden in ["hex_color", "Color::rgb", "Color::hex", "rgb(", "rgba("] {
            assert!(
                !src.contains(forbidden),
                "{name} contains forbidden raw color helper `{forbidden}`"
            );
        }
        // Raw palette literals look like "#RRGGBB" / "#RGB"; none belong in the kit.
        for (i, line) in src.lines().enumerate() {
            if let Some(pos) = line.find('"') {
                let rest = &line[pos + 1..];
                if let Some(end) = rest.find('"') {
                    let literal = &rest[..end];
                    assert!(
                        !(literal.starts_with('#') && literal.len() >= 4),
                        "{name}:{} has raw color literal {literal:?}",
                        i + 1
                    );
                }
            }
        }
    }
    assert!(checked >= 6, "expected kit modules, found {checked}");
}

#[test]
fn notebook_style_matches_web_radii_and_all_palettes_stay_uniform() {
    let nb = Style::new(ChatTokens::resolve(
        Palette::Notebook,
        ThemeMode::Light,
        false,
    ));
    assert!(nb.is_handdrawn());
    for (radius, expected) in [
        (kit_radius::Sm, scale::RADIUS_SM),
        (kit_radius::Md, scale::RADIUS_MD),
        (kit_radius::Lg, scale::RADIUS_LG),
        (kit_radius::Xl, scale::RADIUS_XL),
        (kit_radius::Xl2, scale::RADIUS_2XL),
    ] {
        let c = nb.corners(radius);
        assert!(
            c.iter().all(|r| *r == expected),
            "Notebook {radius:?} must use the web token radius {expected}: {c:?}"
        );
    }
    for palette in Palette::ALL {
        for dark in [false, true] {
            let s = Style::new(ChatTokens::for_appearance(palette, dark));
            let c = s.corners(kit_radius::Xl2);
            assert!(
                c.iter().all(|r| *r == scale::RADIUS_2XL),
                "flat radius {c:?}"
            );
            let md = s.corners(kit_radius::Md);
            assert!(
                md.iter().all(|r| *r == scale::RADIUS_MD),
                "flat radius {md:?}"
            );
        }
    }
    // Compact is a density switch only; colors/radii stay identical.
    let mobile = nb.compact(true);
    assert!(mobile.is_compact());
    assert_eq!(mobile.surface_0, nb.surface_0);
    assert_eq!(
        mobile.corners(kit_radius::Feature),
        nb.corners(kit_radius::Feature)
    );
}

mod kit_radius {
    pub use chat_ui::kit::Radius::{Feature, Lg, Md, Sm, Xl, Xl2};
}

#[test]
fn notebook_fonts_follow_typography_contract() {
    let nb = ChatTokens::for_appearance(Palette::Notebook, false);
    assert_eq!(nb.ui(13.5, 400.0).family, Family::Named("Patrick Hand"));
    assert_eq!(nb.display(21.0, 700.0).family, Family::Named("Caveat"));
    assert_eq!(nb.mono(10.0, 400.0).family, Family::Named("Geist Mono"));
    assert_eq!(nb.body().family, Family::Named("Patrick Hand"));
    assert_eq!(nb.page().family, Family::Named("Caveat"));

    let discord = ChatTokens::for_appearance(Palette::Discord, true);
    assert_eq!(discord.ui(13.5, 400.0).family, Family::Named("Geist"));
    assert_eq!(
        discord.display(21.0, 700.0).family,
        Family::Named("Bricolage Grotesque")
    );
    assert_eq!(
        discord.mono(10.0, 400.0).family,
        Family::Named("Geist Mono")
    );

    // All approved faces ship with the app (`chat_rune::FONTS` in root src/lib.rs).
    let fonts = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("assets")
        .join("fonts");
    for file in [
        "BricolageGrotesque.ttf",
        "Geist.ttf",
        "GeistMono.ttf",
        "Caveat.ttf",
        "PatrickHand.ttf",
    ] {
        let meta = std::fs::metadata(fonts.join(file))
            .unwrap_or_else(|e| panic!("missing bundled font {file}: {e}"));
        assert!(meta.len() > 10_000, "font {file} looks empty");
    }
}

#[test]
fn tone_palettes_are_resolved_for_every_palette_and_mode() {
    for palette in Palette::ALL {
        for dark in [false, true] {
            let s = Style::new(ChatTokens::for_appearance(palette, dark));
            for tone in Tone::ALL {
                let p = s.tone(tone);
                assert!(p.bg.a > 0.0 && p.fg.a > 0.0 && p.border.a > 0.0);
                assert!(p.solid.a > 0.0 && p.on_solid.a > 0.0);
                assert_ne!(
                    p.bg,
                    p.fg,
                    "{} dark={dark} {tone:?} bg/fg collapse",
                    palette.id()
                );
                assert_ne!(
                    p.solid,
                    p.on_solid,
                    "{} dark={dark} {tone:?} solid/on collapse",
                    palette.id()
                );
            }
        }
    }
}

#[test]
fn catalog_is_complete_and_unique() {
    assert_eq!(CATALOG.len(), CATALOG_COUNT);
    assert!(
        CATALOG.len() >= 51,
        "kit expected to cover the full web/Penpot library"
    );
    let mut names = BTreeSet::new();
    for entry in CATALOG {
        assert!(
            names.insert(entry.name),
            "duplicate catalog entry {}",
            entry.name
        );
        assert!(matches!(
            entry.module,
            "controls"
                | "surfaces"
                | "data"
                | "chat"
                | "layout"
                | "forum"
                | "projects"
                | "docs"
                | "appearance"
                | "rich"
                | "tooltip"
        ));
        assert!(
            !entry.variants.is_empty() && !entry.screens.is_empty(),
            "{} lacks docs",
            entry.name
        );
    }
    for required in [
        "Button",
        "IconButton",
        "Badge",
        "Card",
        "Field",
        "Tabs",
        "SegmentedControl",
        "Dropdown",
        "Toast",
        "Callout",
        "EmptyState",
        "Avatar",
        "MessageBubble",
        "Composer",
        "DialogPanel",
        "SettingsSection",
        "AttachmentCard",
        "Comment",
        "DocTreeRow",
        "ForumPostCard",
        "TaskCard",
        "ThemeSwatchTile",
        "VoteRail",
        "RichContent",
        "Tooltip",
        "GradientMark",
    ] {
        assert!(names.contains(required), "catalog missing {required}");
    }
}

#[test]
fn parity_gap_c4_components_cover_manifest_variants_and_themes() {
    // Canonical variant families match design/component-manifest.json spec.
    assert_eq!(CommentVariant::ALL.len(), 6);
    assert_eq!(DocTreeVariant::ALL.len(), 4);
    assert_eq!(ForumPostVariant::ALL.len(), 3);
    assert_eq!(TaskCardVariant::ALL.len(), 4);
    assert_eq!(VoteState::ALL.len(), 3);
    assert_eq!(TooltipSide::ALL.len(), 4);

    let mut pixels = Vec::with_capacity(2 * 2 * 4);
    for _ in 0..4 {
        pixels.extend_from_slice(&[65, 99, 75, 255]);
    }
    let media = rune::Pixels::from_rgba(2, 2, pixels);

    for palette in Palette::ALL {
        for dark in [false, true] {
            for compact in [false, true] {
                let s = Style::new(ChatTokens::for_appearance(palette, dark)).compact(compact);

                for variant in CommentVariant::ALL {
                    let _ = Comment::new("Maya Chen", "MC", "09:31", "Measured paint at 4.1 ms.")
                        .variant(variant)
                        .depth(3)
                        .score(42)
                        .vote(VoteState::Up)
                        .hidden_replies(12)
                        .build(&s);
                    let _ = vote_rail_row(&s, variant);
                }
                for state in VoteState::ALL {
                    let _ = VoteRail::new(42).state(state).build(&s);
                    let _ = VoteRail::new(42)
                        .state(state)
                        .compact(true)
                        .horizontal(true)
                        .build(&s);
                }
                for variant in ForumPostVariant::ALL {
                    let _ = ForumPostCard::new(
                        "Theo Lindqvist",
                        "TL",
                        "08:40",
                        "Tag naming: lowercase, singular",
                        "Keep tags predictable across channels.",
                    )
                    .variant(variant)
                    .tag("Naming", Tone::Neutral)
                    .tag("Decision", Tone::Accent)
                    .score(128)
                    .vote(VoteState::Up)
                    .comments(9)
                    .unread(true)
                    .build(&s);
                    let _ = ForumPostCard::new(
                        "Jonas Berg",
                        "JB",
                        "Yesterday",
                        "Weekly review moves to Thursday",
                        "",
                    )
                    .compact(true)
                    .comments(7)
                    .build(&s);
                    let _ = ForumPostCard::new("Theo", "TL", "08:40", "", "")
                        .deleted(true)
                        .build(&s);
                }
                for variant in TaskCardVariant::ALL {
                    let _ = task_card(&s, "FC-42", "Wire message tokens", variant);
                    let _ = TaskCard::new("FC-43", "Thread panel polish")
                        .variant(variant)
                        .priority(Priority::High)
                        .label("Design", Tone::Accent)
                        .label("Perf", Tone::Warning)
                        .assignees(&["MC", "TL"], 2)
                        .due("Fri")
                        .overdue(variant == TaskCardVariant::Dragging)
                        .meta("2/5")
                        .build(&s);
                }
                for variant in DocTreeVariant::ALL {
                    let _ = DocTreeRow::new("Launch brief")
                        .variant(variant)
                        .depth(1)
                        .glyph(&chat_ui::icons::FILE_TEXT)
                        .badge("proto")
                        .build(&s);
                }
                for palette in Palette::ALL {
                    for preview_dark in [false, true] {
                        let _ = ThemeSwatchTile::new(palette)
                            .dark(preview_dark)
                            .selected(preview_dark)
                            .build(&s);
                    }
                }
                let _ = theme_swatch_tile(&s, Palette::Notebook, dark, true);
                let _ = gradient_mark(&s, false);
                let _ = gradient_mark(&s, true);

                let blocks = vec![
                    RichBlock::paragraph(vec![
                        RichInline::text("Ship "),
                        RichInline::bold("bold"),
                        RichInline::text(", "),
                        RichInline::italic("italic"),
                        RichInline::text(", "),
                        RichInline::code("cargo test"),
                        RichInline::text(" — "),
                        RichInline::link("docs", "https://example.com"),
                        RichInline::text(" "),
                        RichInline::mention("maya"),
                    ]),
                    RichBlock::heading(2, vec![RichInline::text("Goals")]),
                    RichBlock::code("rust", "fn main() {}"),
                    RichBlock::quote(vec![RichBlock::paragraph(vec![RichInline::text(
                        "Quoted line",
                    )])]),
                    RichBlock::list(false, 1, vec![vec![RichInline::text("One")]]),
                    RichBlock::list(true, 1, vec![vec![RichInline::text("First")]]),
                    RichBlock::attachment("brief.md", "12 KB · Markdown", AttachmentStatus::Ready),
                    RichBlock::image("Sketch", Some("Notebook paper"), media.clone(), 96.0),
                    RichBlock::Rule,
                ];
                let _ = RichContent::new(blocks.clone()).build(&s);
                let _ = RichContent::new(blocks).on_accent(true).build(&s);

                for side in TooltipSide::ALL {
                    for variant in [TooltipVariant::Label, TooltipVariant::Panel] {
                        let _ = Tooltip::label("Upvote")
                            .variant(variant)
                            .side(side)
                            .delay_ms(180)
                            .shortcut("⌘K")
                            .build(&s, "parity-anchor");
                    }
                }
                let _ = Tooltip::label("Upvote").attach(rune::el());
                let _ = Tooltip::panel("Replying in thread", "Posts are visible to the workspace")
                    .side(TooltipSide::Left)
                    .attach(rune::el());
            }
        }
    }
}

fn vote_rail_row(s: &Style, variant: CommentVariant) -> rune::El {
    // Comment action-row vote pill exercises every comment variant above.
    VoteRail::new(42)
        .state(VoteState::Neutral)
        .compact(true)
        .horizontal(true)
        .build(s)
        .key(format!("c4-vote-{}", variant.id()))
}

#[test]
fn tooltip_attach_lands_native_runes_help_once_on_the_trigger() {
    use rune::{Cx, El, Env, Runtime};

    #[derive(Default)]
    struct Host;

    fn view(_: &Host, _: &mut Cx<Host>) -> El {
        let trigger = rune::row()
            .key("tip-trigger")
            .role("button")
            .label("Search")
            .focusable(true);
        let attached = Tooltip::label("Search messages")
            .side(TooltipSide::Bottom)
            .shortcut("⌘K")
            .attach(trigger);
        rune::col().size(240.0, 80.0).child(attached)
    }

    let mut rt = Runtime::new(Host, view, (240.0, 80.0), Env::new(true, 1.0));
    rt.frame(0.0);
    let elements = rt.elements();
    let trigger = elements
        .iter()
        .find(|element| element.key.as_deref() == Some("tip-trigger"))
        .expect("attached trigger in element tree");
    assert_eq!(trigger.help.as_deref(), Some("Search messages ⌘K"));
    assert_eq!(
        elements
            .iter()
            .filter(|element| element.help.as_deref() == Some("Search messages ⌘K"))
            .count(),
        1,
        "attach must emit a single help tooltip, not duplicate .help"
    );
    let trigger = elements
        .iter()
        .find(|element| element.key.as_deref() == Some("tip-trigger"))
        .unwrap();
    assert_ne!(trigger.help, trigger.description);
}

#[test]
fn size_variants_match_web_design_lab_geometry() {
    assert_eq!(
        ButtonSize::ALL.map(|size| size.height()),
        [32.0, 36.0, 40.0]
    );
    assert_eq!(IconButtonSize::ALL.map(|size| size.px()), [32.0, 36.0]);
    assert_eq!(IconButtonSize::from(28.0).px(), 28.0);

    assert_eq!(
        SwitchSize::ALL.map(|size| size.track()),
        [(32.0, 18.0), (36.0, 20.0), (44.0, 24.0)]
    );
    assert_eq!(SwitchSize::ALL.map(|size| size.knob()), [12.0, 16.0, 20.0]);

    assert_eq!(KbdSize::ALL.map(|size| size.height()), [20.0, 24.0]);
    assert_eq!(KbdSize::ALL.map(|size| size.font_px()), [11.0, 11.5]);

    assert_eq!(TabsSize::ALL.map(|size| size.height()), [36.0, 40.0]);
    assert_eq!(TabsSize::ALL.map(|size| size.px()), [12.0, 14.0]);

    assert_eq!(SegmentedSize::ALL.map(|size| size.height()), [28.0, 32.0]);
    assert_eq!(SegmentedSize::ALL.map(|size| size.px()), [12.0, 14.0]);
    assert_eq!(SegmentedSize::ALL.map(|size| size.font_px()), [12.5, 13.0]);

    assert_eq!(FieldSize::ALL.map(|size| size.height()), [32.0, 36.0, 40.0]);
    assert_eq!(
        FieldSize::ALL.map(|size| size.font_px()),
        [13.0, 13.0, 14.0]
    );

    assert_eq!(
        ProgressBarSize::ALL.map(|size| size.height()),
        [2.0, 3.0, 4.0, 6.0]
    );
    assert_eq!(
        SpinnerSize::ALL.map(|size| size.px()),
        [12.0, 16.0, 20.0, 28.0]
    );
    assert_eq!(SpinnerSize::from(14.0).px(), 14.0);

    assert_eq!(PageHeaderSize::Sm.title_px(false), 19.0);
    assert_eq!(PageHeaderSize::Md.title_px(true), 24.0);
    assert_eq!(PageHeaderSize::Md.title_px(false), 28.0);

    assert_eq!(
        AvatarSize::ALL.map(|size| size.px()),
        [20.0, 24.0, 32.0, 40.0, 64.0]
    );
}
