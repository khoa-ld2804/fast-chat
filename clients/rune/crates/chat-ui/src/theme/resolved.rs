use rune::{Color, El};

use super::palette::{Palette, ThemeMode};
use super::tokens::ChatTokens;

impl ChatTokens {
    pub fn resolve(palette: Palette, mode: ThemeMode, system_dark: bool) -> Self {
        Self::for_appearance(palette, mode.resolve(system_dark))
    }

    pub fn for_appearance(palette: Palette, dark: bool) -> Self {
        match (palette, dark) {
            (Palette::Discord, true) => Self::discord_dark(),
            (Palette::Discord, false) => Self::discord_light(),
            (Palette::Slack, true) => Self::slack_dark(),
            (Palette::Slack, false) => Self::slack_light(),
            (Palette::Linear, true) => Self::linear_dark(),
            (Palette::Linear, false) => Self::linear_light(),
            (Palette::Mono, true) => Self::mono_dark(),
            (Palette::Mono, false) => Self::mono_light(),
            (Palette::Notebook, true) => Self::notebook_dark(),
            (Palette::Notebook, false) => Self::notebook_light(),
        }
    }

    /// Theme-aware UI/body style: Patrick Hand on Notebook paper, Geist elsewhere.
    pub fn ui(&self, size: f32, weight: f32) -> rune::tok::TextStyle {
        use rune::tok::{Family, TextStyle};
        if self.handdrawn {
            TextStyle::new(size, weight.max(400.0))
                .family(Family::Named("Patrick Hand"))
                .lh(size * 1.5)
        } else {
            TextStyle::new(size, weight)
                .family(Family::Named("Geist"))
                .lh(size * 1.38)
        }
    }

    /// Theme-aware display/heading style: Caveat on Notebook, Bricolage Grotesque elsewhere.
    pub fn display(&self, size: f32, weight: f32) -> rune::tok::TextStyle {
        use rune::tok::{Family, TextStyle};
        if self.handdrawn {
            TextStyle::new(size, weight.max(600.0))
                .family(Family::Named("Caveat"))
                .lh(size * 1.05)
        } else {
            TextStyle::new(size, weight)
                .family(Family::Named("Bricolage Grotesque"))
                .lh(size * 1.24)
                .tracking(-size * 0.018)
        }
    }

    /// Mono metadata style (timestamps, keycaps, counts): Geist Mono in every theme.
    pub fn mono(&self, size: f32, weight: f32) -> rune::tok::TextStyle {
        use rune::tok::{Family, TextStyle};
        TextStyle::new(size, weight)
            .family(Family::Named("Geist Mono"))
            .lh(size * 1.32)
    }

    /// Hand-cut ink shadow colour for sketch surfaces (transparent elsewhere).
    pub fn ink_shadow_color(&self) -> Color {
        if self.handdrawn {
            self.text_primary.alpha(if self.dark { 0.38 } else { 0.22 })
        } else {
            self.surface_inset.alpha(0.0)
        }
    }

    /// Quiet highlighter wash for notes/warnings.
    pub fn marker_wash(&self) -> Color {
        self.warning.alpha(if self.handdrawn { 0.22 } else { 0.12 })
    }

    /// Body copy: Patrick Hand on paper, Geist elsewhere.
    pub fn body(&self) -> rune::tok::TextStyle {
        self.ui(13.5, 400.0)
    }

    /// Emphasised body (sender names, primary values).
    pub fn strong(&self) -> rune::tok::TextStyle {
        self.ui(13.5, 600.0)
    }

    /// Labels / buttons.
    pub fn label(&self) -> rune::tok::TextStyle {
        self.ui(12.5, if self.handdrawn { 400.0 } else { 560.0 })
    }

    /// Section labels.
    pub fn section(&self) -> rune::tok::TextStyle {
        self.ui(11.5, if self.handdrawn { 400.0 } else { 650.0 })
    }

    /// Small secondary copy.
    pub fn caption(&self) -> rune::tok::TextStyle {
        self.ui(11.5, 400.0)
    }

    /// Page titles (Caveat large on paper, Bricolage elsewhere).
    pub fn page(&self) -> rune::tok::TextStyle {
        self.display(21.0, 700.0)
    }

    /// Card / post titles.
    pub fn card_title(&self) -> rune::tok::TextStyle {
        self.display(16.0, 700.0)
    }

    /// Pane header titles.
    pub fn pane_title(&self) -> rune::tok::TextStyle {
        self.display(15.0, 700.0)
    }

    /// Primary headings (legacy `type_::TITLE` usages).
    pub fn heading(&self) -> rune::tok::TextStyle {
        self.display(17.0, 680.0)
    }

    /// Hero display heading.
    pub fn hero(&self) -> rune::tok::TextStyle {
        self.display(40.0, 750.0)
    }

    /// Data/timestamps/shortcuts, Geist Mono in every theme.
    pub fn mono_label(&self) -> rune::tok::TextStyle {
        self.mono(10.0, 400.0)
    }

    /// Inline code / mono body.
    pub fn mono_body(&self) -> rune::tok::TextStyle {
        self.mono(12.0, 450.0)
    }

    /// Apply a subtle hairline border (kept for legacy call sites).
    pub fn border_ink(self, e: El) -> El {
        if self.handdrawn {
            e.border(1.0, self.border_strong).border_dash(5.0, 3.0)
        } else {
            e.border(1.0, self.border_subtle)
        }
    }

    /// Offset ink shadow (no blur) on sketch surfaces, flat elsewhere.
    pub fn ink_shadow(self, e: El, lift: f32) -> El {
        if self.handdrawn {
            e.shadow(lift, 0.0, self.ink_shadow_color())
        } else {
            e
        }
    }

    /// Dotted sketchbook paper shape for builder chains (empty elsewhere).
    pub fn paper_shape(self) -> rune::Shape {
        if self.handdrawn {
            paper_dots_shape(self.dark)
        } else {
            rune::Shape::new()
        }
    }

    /// Dotted sketchbook paper canvas on opaque roots (Notebook only).
    pub fn paper(self, e: El) -> El {
        if self.handdrawn {
            e.shape(paper_dots_shape(self.dark))
        } else {
            e
        }
    }

    /// Highlighter note wash used for pinned/warning callouts on paper.
    pub fn marker(self, color: Color) -> Color {
        color.mix(self.marker_wash(), if self.handdrawn { 0.35 } else { 0.15 })
    }

    /// Convenience accessors named after Rune's built-in `tok::Theme`
    /// fields so helpers can accept either theme shape conceptually.
    pub fn bg(&self) -> Color {
        self.surface_0
    }

    pub fn text(&self) -> Color {
        self.text_primary
    }

    fn discord_dark() -> Self {
        let h = hex_color;
        Self {
            dark: true,
            handdrawn: false,
            surface_0: h("#141821"),
            surface_1: h("#1B202C"),
            surface_2: h("#242A39"),
            surface_3: h("#2E3547"),
            surface_inset: h("#0F131B"),
            border_subtle: h("#3A435C"),
            border_strong: h("#7481A8"),
            text_primary: h("#F4F6FC"),
            text_secondary: h("#CDD4E8"),
            text_tertiary: h("#A9B2CE"),
            text_on_accent: h("#FBFCFE"),
            accent: h("#5662F0"),
            accent_hover: h("#4653C8"),
            accent_soft: h("#262C5E"),
            accent_border: h("#6F7BFA"),
            accent_text: h("#C3C9FF"),
            accent_2: h("#EB459E"),
            success: h("#3CEBA5"),
            warning: h("#FFD166"),
            danger: h("#FF7286"),
            danger_soft: h("#4A1D27"),
            success_soft: h("#3CEBA5").mix(h("#1B202C"), 0.76),
            warning_soft: h("#FFD166").mix(h("#1B202C"), 0.76),
            bubble_mine_bg: h("#5662F0"),
            bubble_mine_fg: h("#FBFCFE"),
            bubble_other_bg: h("#242A39"),
            bubble_other_fg: h("#F4F6FC"),
            focus_ring: h("#9AA4FF"),
        }
    }

    fn discord_light() -> Self {
        let h = hex_color;
        Self {
            dark: false,
            handdrawn: false,
            surface_0: h("#F1F3F8"),
            surface_1: h("#FCFDFF"),
            surface_2: h("#E4E9F3"),
            surface_3: h("#D1D8E9"),
            surface_inset: h("#DCE2EF"),
            border_subtle: h("#BCC5DA"),
            border_strong: h("#657197"),
            text_primary: h("#0E1017"),
            text_secondary: h("#2C3348"),
            text_tertiary: h("#4B5572"),
            text_on_accent: h("#FBFCFE"),
            accent: h("#4653E0"),
            accent_hover: h("#3440C4"),
            accent_soft: h("#DDE2FF"),
            accent_border: h("#616DD2"),
            accent_text: h("#2E3AB8"),
            accent_2: h("#B8236F"),
            success: h("#0A6840"),
            warning: h("#7A4A00"),
            danger: h("#B31C37"),
            danger_soft: h("#FFE1E8"),
            success_soft: h("#0A6840").mix(h("#FCFDFF"), 0.82),
            warning_soft: h("#7A4A00").mix(h("#FCFDFF"), 0.82),
            bubble_mine_bg: h("#4653E0"),
            bubble_mine_fg: h("#FBFCFE"),
            bubble_other_bg: h("#E2E7F2"),
            bubble_other_fg: h("#0E1017"),
            focus_ring: h("#3440C4"),
        }
    }

    fn slack_dark() -> Self {
        let h = hex_color;
        Self {
            dark: true,
            handdrawn: false,
            surface_0: h("#202428"),
            surface_1: h("#282C31"),
            surface_2: h("#31363C"),
            surface_3: h("#3C4249"),
            surface_inset: h("#181B1F"),
            border_subtle: h("#454B54"),
            border_strong: h("#84909D"),
            text_primary: h("#F7F8F9"),
            text_secondary: h("#D2D6DB"),
            text_tertiary: h("#ADB3BA"),
            text_on_accent: h("#FBFCFD"),
            accent: h("#1F77BC"),
            accent_hover: h("#145E9A"),
            accent_soft: h("#1B3B54"),
            accent_border: h("#4595CF"),
            accent_text: h("#8FD0FF"),
            accent_2: h("#F0336A"),
            success: h("#3CCB8E"),
            warning: h("#ECB22E"),
            danger: h("#FF8CA0"),
            danger_soft: h("#4A1728"),
            success_soft: h("#3CCB8E").mix(h("#282C31"), 0.76),
            warning_soft: h("#ECB22E").mix(h("#282C31"), 0.76),
            bubble_mine_bg: h("#1F77BC"),
            bubble_mine_fg: h("#FBFCFD"),
            bubble_other_bg: h("#282C31"),
            bubble_other_fg: h("#F7F8F9"),
            focus_ring: h("#8FD0FF"),
        }
    }

    fn slack_light() -> Self {
        let h = hex_color;
        Self {
            dark: false,
            handdrawn: false,
            surface_0: h("#F3F3F3"),
            surface_1: h("#FCFCFC"),
            surface_2: h("#E7E7E7"),
            surface_3: h("#D4D4D4"),
            surface_inset: h("#DEDEDE"),
            border_subtle: h("#BDBDBD"),
            border_strong: h("#6D6D6D"),
            text_primary: h("#1A1A1C"),
            text_secondary: h("#3B3B3E"),
            text_tertiary: h("#535356"),
            text_on_accent: h("#FCFCFD"),
            accent: h("#611F69"),
            accent_hover: h("#4A154B"),
            accent_soft: h("#F1E1F4"),
            accent_border: h("#9154A0"),
            accent_text: h("#611F69"),
            accent_2: h("#B01A48"),
            success: h("#066843"),
            warning: h("#7A4E00"),
            danger: h("#B01A44"),
            danger_soft: h("#FFE0E8"),
            success_soft: h("#066843").mix(h("#FCFCFC"), 0.82),
            warning_soft: h("#7A4E00").mix(h("#FCFCFC"), 0.82),
            bubble_mine_bg: h("#611F69"),
            bubble_mine_fg: h("#FCFCFD"),
            bubble_other_bg: h("#E2E2E2"),
            bubble_other_fg: h("#1A1A1C"),
            focus_ring: h("#5A1C63"),
        }
    }

    fn linear_dark() -> Self {
        let h = hex_color;
        Self {
            dark: true,
            handdrawn: false,
            surface_0: h("#121317"),
            surface_1: h("#191B20"),
            surface_2: h("#22252B"),
            surface_3: h("#2C3038"),
            surface_inset: h("#0D0E12"),
            border_subtle: h("#363B46"),
            border_strong: h("#6E7892"),
            text_primary: h("#F4F6FA"),
            text_secondary: h("#CBD1DD"),
            text_tertiary: h("#A6AFC2"),
            text_on_accent: h("#0D0F14"),
            accent: h("#6E79FF"),
            accent_hover: h("#8B94FF"),
            accent_soft: h("#242A5C"),
            accent_border: h("#6A75EA"),
            accent_text: h("#BCC2FF"),
            accent_2: h("#22D3EE"),
            success: h("#4ADE9F"),
            warning: h("#FFBE5C"),
            danger: h("#FF7A7A"),
            danger_soft: h("#4A2024"),
            success_soft: h("#4ADE9F").mix(h("#191B20"), 0.76),
            warning_soft: h("#FFBE5C").mix(h("#191B20"), 0.76),
            bubble_mine_bg: h("#6E79FF"),
            bubble_mine_fg: h("#0D0F14"),
            bubble_other_bg: h("#22252B"),
            bubble_other_fg: h("#F4F6FA"),
            focus_ring: h("#BCC2FF"),
        }
    }

    fn linear_light() -> Self {
        let h = hex_color;
        Self {
            dark: false,
            handdrawn: false,
            surface_0: h("#F3F4F7"),
            surface_1: h("#FCFCFE"),
            surface_2: h("#E5E8F0"),
            surface_3: h("#D3D8E5"),
            surface_inset: h("#DBDFEA"),
            border_subtle: h("#BDC3D1"),
            border_strong: h("#66708B"),
            text_primary: h("#0D0F14"),
            text_secondary: h("#2E3340"),
            text_tertiary: h("#4C5365"),
            text_on_accent: h("#FBFCFE"),
            accent: h("#4652D9"),
            accent_hover: h("#3642C2"),
            accent_soft: h("#DEE2FF"),
            accent_border: h("#616CD5"),
            accent_text: h("#3642C2"),
            accent_2: h("#9E2168"),
            success: h("#0A6840"),
            warning: h("#7A4A00"),
            danger: h("#B31C37"),
            danger_soft: h("#FFE1E8"),
            success_soft: h("#0A6840").mix(h("#FCFCFE"), 0.82),
            warning_soft: h("#7A4A00").mix(h("#FCFCFE"), 0.82),
            bubble_mine_bg: h("#4652D9"),
            bubble_mine_fg: h("#FBFCFE"),
            bubble_other_bg: h("#E1E4EE"),
            bubble_other_fg: h("#0D0F14"),
            focus_ring: h("#3642C2"),
        }
    }

    fn mono_dark() -> Self {
        let h = hex_color;
        Self {
            dark: true,
            handdrawn: false,
            surface_0: h("#151515"),
            surface_1: h("#1D1D1D"),
            surface_2: h("#262626"),
            surface_3: h("#313131"),
            surface_inset: h("#101010"),
            border_subtle: h("#3D3D3D"),
            border_strong: h("#7A7A7A"),
            text_primary: h("#F5F5F5"),
            text_secondary: h("#D4D4D4"),
            text_tertiary: h("#B0B0B0"),
            text_on_accent: h("#151515"),
            accent: h("#F2F2F2"),
            accent_hover: h("#DCDCDC"),
            accent_soft: h("#2E2E2E"),
            accent_border: h("#959595"),
            accent_text: h("#F5F5F5"),
            accent_2: h("#8A8A8A"),
            success: h("#F2F2F2"),
            warning: h("#D6D6D6"),
            danger: h("#F5F5F5"),
            danger_soft: h("#3E3E3E"),
            success_soft: h("#F2F2F2").mix(h("#1D1D1D"), 0.76),
            warning_soft: h("#D6D6D6").mix(h("#1D1D1D"), 0.76),
            bubble_mine_bg: h("#F2F2F2"),
            bubble_mine_fg: h("#151515"),
            bubble_other_bg: h("#262626"),
            bubble_other_fg: h("#F5F5F5"),
            focus_ring: h("#FAFAFA"),
        }
    }

    fn mono_light() -> Self {
        let h = hex_color;
        Self {
            dark: false,
            handdrawn: false,
            surface_0: h("#F2F2F2"),
            surface_1: h("#FBFBFB"),
            surface_2: h("#E5E5E5"),
            surface_3: h("#D3D3D3"),
            surface_inset: h("#DDDDDD"),
            border_subtle: h("#BDBDBD"),
            border_strong: h("#707070"),
            text_primary: h("#141414"),
            text_secondary: h("#323232"),
            text_tertiary: h("#4D4D4D"),
            text_on_accent: h("#FBFBFB"),
            accent: h("#1F1F1F"),
            accent_hover: h("#383838"),
            accent_soft: h("#E4E4E4"),
            accent_border: h("#707070"),
            accent_text: h("#1A1A1A"),
            accent_2: h("#4A4A4A"),
            success: h("#1F1F1F"),
            warning: h("#3D3D3D"),
            danger: h("#141414"),
            danger_soft: h("#E5E5E5"),
            success_soft: h("#1F1F1F").mix(h("#FBFBFB"), 0.82),
            warning_soft: h("#3D3D3D").mix(h("#FBFBFB"), 0.82),
            bubble_mine_bg: h("#1F1F1F"),
            bubble_mine_fg: h("#FBFBFB"),
            bubble_other_bg: h("#E3E3E3"),
            bubble_other_fg: h("#141414"),
            focus_ring: h("#1A1A1A"),
        }
    }

    fn notebook_dark() -> Self {
        let h = hex_color;
        Self {
            dark: true,
            handdrawn: true,
            surface_0: h("#1C1B19"),
            surface_1: h("#24221F"),
            surface_2: h("#2D2A26"),
            surface_3: h("#39352F"),
            surface_inset: h("#141312"),
            border_subtle: h("#4B453C"),
            border_strong: h("#928A7C"),
            text_primary: h("#F0E9DC"),
            text_secondary: h("#D6CDBE"),
            text_tertiary: h("#B3AA9A"),
            text_on_accent: h("#121913"),
            accent: h("#91AD96"),
            accent_hover: h("#A5BEA8"),
            accent_soft: h("#2A352D"),
            accent_border: h("#7B947F"),
            accent_text: h("#C8D9CB"),
            accent_2: h("#E8877A"),
            success: h("#7BD3A0"),
            warning: h("#F0D264"),
            danger: h("#F28B80"),
            danger_soft: h("#42221F"),
            success_soft: h("#1D3A2C"),
            warning_soft: h("#3E361A"),
            bubble_mine_bg: h("#91AD96"),
            bubble_mine_fg: h("#121913"),
            bubble_other_bg: h("#2D2A26"),
            bubble_other_fg: h("#F0E9DC"),
            focus_ring: h("#9CB6A0"),
        }
    }

    fn notebook_light() -> Self {
        let h = hex_color;
        Self {
            dark: false,
            handdrawn: true,
            surface_0: h("#F6F1E7"),
            surface_1: h("#FCFAF4"),
            surface_2: h("#EDE6D8"),
            surface_3: h("#E2D9C8"),
            surface_inset: h("#EAE3D4"),
            border_subtle: h("#C6BCAB"),
            border_strong: h("#6B6459"),
            text_primary: h("#2A2722"),
            text_secondary: h("#453F37"),
            text_tertiary: h("#5C554B"),
            text_on_accent: h("#FCFBF6"),
            accent: h("#41634B"),
            accent_hover: h("#35533D"),
            accent_soft: h("#E4ECE4"),
            accent_border: h("#5E7C6A"),
            accent_text: h("#365A42"),
            accent_2: h("#B93E30"),
            success: h("#236B4A"),
            warning: h("#6B4C00"),
            danger: h("#B3342B"),
            danger_soft: h("#F7DAD4"),
            success_soft: h("#D8EBDD"),
            warning_soft: h("#F5E5A4"),
            bubble_mine_bg: h("#4F755B"),
            bubble_mine_fg: h("#FCFBF6"),
            bubble_other_bg: h("#EDE6D8"),
            bubble_other_fg: h("#2A2722"),
            focus_ring: h("#42654E"),
        }
    }
}
/// Dotted-paper vector shape (2 px dots on an 18 px grid in a 360×400 box).
fn paper_dots_shape(dark: bool) -> rune::Shape {
    let dot = if dark {
        rune::Color {
            r: 1.0,
            g: 1.0,
            b: 1.0,
            a: 0.045,
        }
    } else {
        rune::Color {
            r: 42.0 / 255.0,
            g: 39.0 / 255.0,
            b: 34.0 / 255.0,
            a: 0.08,
        }
    };
    let cols = (360 - 1 + 17) / 18;
    let rows = (400 - 1 + 17) / 18;
    let mut shape = rune::Shape::with_capacity(cols * rows).view_box(360.0, 400.0);
    let mut y = 1;
    while y < 400 {
        let mut x = 1;
        while x < 360 {
            shape.ops.push(rune::shape::Op::rect_with_radii(
                [x as f32 - 1.0, y as f32 - 1.0, 2.0, 2.0],
                [1.0; 4],
                dot,
            ));
            x += 18;
        }
        y += 18;
    }
    shape
}
fn hex_color(hex: &str) -> Color {
    rune::hex(hex).expect("theme token must be a valid hex color")
}
