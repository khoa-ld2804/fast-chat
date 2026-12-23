/// Type styles using the approved product faces (Geist UI/body, Geist Mono for
/// data/shortcuts, Bricolage Grotesque for display headings). Font bytes are
/// registered by the app (`AppSpec::fonts`).
pub mod type_ {
    use rune::tok::{Family, TextStyle};

    const SANS_FAMILY: Family = Family::Named("Geist");
    const MONO_FAMILY: Family = Family::Named("Geist Mono");
    const DISPLAY_FAMILY: Family = Family::Named("Bricolage Grotesque");

    /// Hero / auth / large editorial headline.
    pub const HERO: TextStyle = TextStyle::new(40.0, 750.0)
        .family(DISPLAY_FAMILY)
        .lh(42.0)
        .tracking(-1.1);
    /// Page title (Projects, Settings, Forum feed).
    pub const PAGE: TextStyle = TextStyle::new(21.0, 700.0)
        .family(DISPLAY_FAMILY)
        .lh(26.0)
        .tracking(-0.45);
    /// Card / post title.
    pub const CARD_TITLE: TextStyle = TextStyle::new(16.0, 700.0)
        .family(DISPLAY_FAMILY)
        .lh(21.0)
        .tracking(-0.25);
    /// Pane header title (channel name, workspace name).
    pub const PANE_TITLE: TextStyle = TextStyle::new(15.0, 700.0)
        .family(DISPLAY_FAMILY)
        .lh(19.0)
        .tracking(-0.2);
    /// UI body copy.
    pub const BODY: TextStyle = TextStyle::new(13.5, 400.0).family(SANS_FAMILY).lh(19.0);
    /// Emphasized body / message sender.
    pub const BODY_STRONG: TextStyle = TextStyle::new(13.5, 620.0).family(SANS_FAMILY).lh(18.0);
    /// UI labels, buttons, form labels.
    pub const LABEL: TextStyle = TextStyle::new(12.5, 560.0).family(SANS_FAMILY).lh(16.0);
    /// Section / column headings.
    pub const SECTION: TextStyle = TextStyle::new(11.5, 650.0).family(SANS_FAMILY).lh(15.0);
    /// Secondary micro copy.
    pub const CAPTION: TextStyle = TextStyle::new(11.5, 450.0).family(SANS_FAMILY).lh(15.0);
    /// Short metadata (timestamps, counts, keycaps, IDs).
    pub const MONO: TextStyle = TextStyle::new(10.5, 500.0).family(MONO_FAMILY).lh(14.0);
    /// Slightly larger mono for code blocks / inline code.
    pub const MONO_BODY: TextStyle = TextStyle::new(12.0, 450.0).family(MONO_FAMILY).lh(17.0);
}

/// Type styles using approved faces without clashing with `rune::tok::type_`.
pub mod type_styles {
    pub use super::type_::{
        BODY, BODY_STRONG, CAPTION, CARD_TITLE, HERO, LABEL, MONO, MONO_BODY, PAGE, PANE_TITLE,
        SECTION,
    };
}

/// Shared numeric scales (`palettes.css` shared :root + docs/04 §2.2).
pub mod scale {
    /// CSS `--radius-sm`..`--radius-2xl` (arcade-tight radii, no pills).
    pub const RADIUS_SM: f32 = 3.0;
    pub const RADIUS_MD: f32 = 5.0;
    pub const RADIUS_LG: f32 = 7.0;
    pub const RADIUS_XL: f32 = 10.0;
    pub const RADIUS_2XL: f32 = 14.0;

    /// Spacing steps (4px base).
    pub const SPACE_1: f32 = 4.0;
    pub const SPACE_2: f32 = 8.0;
    pub const SPACE_3: f32 = 12.0;
    pub const SPACE_4: f32 = 16.0;
    pub const SPACE_5: f32 = 20.0;
    pub const SPACE_6: f32 = 24.0;

    /// Default UI/message font size (web `--font-size-ui: 13.5px`).
    pub const FONT_UI: f32 = 13.5;
    /// Minimum touch target on mobile.
    pub const TOUCH_TARGET: f32 = 48.0;
    /// Far-left workspace rail width (web `--rail-w`).
    pub const RAIL_WIDTH: f32 = 52.0;
    /// Desktop sidebar width (web `--sidebar-w`).
    pub const SIDEBAR_WIDTH: f32 = 260.0;
    /// Pane header height (web `--header-h`).
    pub const HEADER_HEIGHT: f32 = 50.0;
    /// Shell switches to compact single-pane navigation below this width.
    pub const COMPACT_BREAKPOINT: f32 = 760.0;
    /// Maximum readable transcript width.
    pub const CONTENT_MAX_WIDTH: f32 = 920.0;
    /// Avatar sizes from docs/04 §2.2.
    pub const AVATAR_LG: f32 = 40.0;
    pub const AVATAR_MD: f32 = 32.0;
    pub const AVATAR_SM: f32 = 24.0;
}
