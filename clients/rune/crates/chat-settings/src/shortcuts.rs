//! Keyboard shortcut registry and conflict detection.
//!
//! Covers every key binding actually wired in the web product:
//! global search (`Ctrl/⌘+K`), Escape dismissal, composer send/newline
//! (Enter vs editor mode), Markdown editor formatting (`Ctrl/⌘+B/I/E/K`),
//! document save (`Ctrl/⌘+S`), search overlay scope selection (`Ctrl/⌘+1..5`,
//! Tab, Enter, Arrows) and forum raster arrow navigation.

use std::collections::BTreeSet;
use std::fmt;

/// Context scope in which a binding is active. Identical chords in disjoint
/// scopes do not conflict (e.g. global `Mod+K` search vs editor `Mod+K` link).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum ShortcutScope {
    Global,
    Composer,
    MarkdownEditor,
    Document,
    SearchOverlay,
    Forum,
    Settings,
}

impl ShortcutScope {
    pub const fn id(self) -> &'static str {
        match self {
            ShortcutScope::Global => "global",
            ShortcutScope::Composer => "composer",
            ShortcutScope::MarkdownEditor => "markdown-editor",
            ShortcutScope::Document => "document",
            ShortcutScope::SearchOverlay => "search-overlay",
            ShortcutScope::Forum => "forum",
            ShortcutScope::Settings => "settings",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            ShortcutScope::Global => "Global",
            ShortcutScope::Composer => "Composer",
            ShortcutScope::MarkdownEditor => "Markdown editor",
            ShortcutScope::Document => "Document",
            ShortcutScope::SearchOverlay => "Search overlay",
            ShortcutScope::Forum => "Forum",
            ShortcutScope::Settings => "Settings",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum ShortcutAction {
    SearchMessages,
    DismissOverlay,
    ToggleSidebar,
    CloseThread,
    CancelReply,
    SendMessage,
    InsertNewLine,
    Bold,
    Italic,
    InlineCode,
    InsertLink,
    SaveDocument,
    SelectScope1,
    SelectScope2,
    SelectScope3,
    SelectScope4,
    SelectScope5,
    NextResult,
    PreviousResult,
    OpenResult,
    SearchCycleScope,
    ForumNextPost,
    ForumPreviousPost,
}

impl ShortcutAction {
    /// Human label shown in the Keyboard Shortcuts settings section.
    pub const fn label(self) -> &'static str {
        match self {
            ShortcutAction::SearchMessages => "Search messages",
            ShortcutAction::DismissOverlay => "Close panel / clear overlay",
            ShortcutAction::ToggleSidebar => "Close mobile sidebar",
            ShortcutAction::CloseThread => "Close thread panel",
            ShortcutAction::CancelReply => "Cancel reply target",
            ShortcutAction::SendMessage => "Send message",
            ShortcutAction::InsertNewLine => "Insert new line",
            ShortcutAction::Bold => "Bold",
            ShortcutAction::Italic => "Italic",
            ShortcutAction::InlineCode => "Inline code",
            ShortcutAction::InsertLink => "Insert link",
            ShortcutAction::SaveDocument => "Save document",
            ShortcutAction::SelectScope1 => "Search scope: all",
            ShortcutAction::SelectScope2 => "Search scope: channels",
            ShortcutAction::SelectScope3 => "Search scope: DMs",
            ShortcutAction::SelectScope4 => "Search scope: forum",
            ShortcutAction::SelectScope5 => "Search scope: docs",
            ShortcutAction::NextResult => "Next result",
            ShortcutAction::PreviousResult => "Previous result",
            ShortcutAction::OpenResult => "Open selected result",
            ShortcutAction::SearchCycleScope => "Cycle search scope",
            ShortcutAction::ForumNextPost => "Next forum post",
            ShortcutAction::ForumPreviousPost => "Previous forum post",
        }
    }
}

/// Canonical chord: optional `Mod` (Ctrl on Linux/Windows, ⌘ on macOS) plus
/// optional Shift plus one key (`K`, `Escape`, `Enter`, `1`, `ArrowDown`, …).
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub struct KeyChord {
    pub primary: bool,
    pub shift: bool,
    pub alt: bool,
    pub key: String,
}

impl KeyChord {
    /// Parse `"Mod+K"`, `"Shift+Enter"`, `"Escape"`, `"Mod+Shift+Z"`, `"⌘K"`.
    pub fn parse(raw: &str) -> Result<Self, ShortcutParseError> {
        let mut chord = KeyChord {
            primary: false,
            shift: false,
            alt: false,
            key: String::new(),
        };
        let normalized = raw.trim().replace('⌘', "Mod+").replace('⌥', "Alt+");
        let normalized = normalized.trim_end_matches('+').replace("++", "+plus+");
        for (index, part) in normalized.split('+').filter(|p| !p.is_empty()).enumerate() {
            let lower = part.trim().to_ascii_lowercase();
            match lower.as_str() {
                "mod" | "ctrl" | "control" | "cmd" | "command" | "meta" => chord.primary = true,
                "shift" => chord.shift = true,
                "alt" | "option" | "opt" => chord.alt = true,
                _ => {
                    chord.key = canonical_key(part.trim());
                    if index == 0 && normalized.contains('+') {
                        return Err(ShortcutParseError::InvalidKey(part.to_owned()));
                    }
                }
            }
        }
        if chord.key.is_empty() {
            return Err(ShortcutParseError::MissingKey);
        }
        Ok(chord)
    }

    /// Canonical lowercase token used for duplicate detection.
    pub fn canonical(&self) -> String {
        let mut out = String::new();
        if self.primary {
            out.push_str("mod+");
        }
        if self.shift {
            out.push_str("shift+");
        }
        if self.alt {
            out.push_str("alt+");
        }
        out.push_str(&self.key.to_ascii_lowercase());
        out
    }

    /// Display form for the current desktop platform: `Ctrl+K` on
    /// Linux/Windows, `⌘+K` on Apple platforms. Keeps the `Ctrl/⌘` shortcut
    /// labels in ASCII away from macOS so Linux UI never needs the system
    /// symbol-font fallback just to draw a keycap.
    pub fn display_native(&self) -> String {
        let display = self.display();
        if cfg!(target_vendor = "apple") {
            display
        } else {
            display.replace("Ctrl/⌘", "Ctrl")
        }
    }

    /// Display form for native UI (`Ctrl/⌘+K`, `Shift+Enter`, `Esc`).
    pub fn display(&self) -> String {
        let mut parts: Vec<String> = Vec::new();
        if self.primary {
            parts.push("Ctrl/⌘".into());
        }
        if self.shift {
            parts.push("Shift".into());
        }
        if self.alt {
            parts.push("Alt".into());
        }
        if !self.key.is_empty() {
            parts.push(match self.key.as_str() {
                "Escape" => "Esc".into(),
                other => other.to_owned(),
            });
        }
        parts.join("+")
    }

    pub fn matches_key(&self, key: &str, ctrl: bool, meta: bool, shift: bool, alt: bool) -> bool {
        let primary = ctrl || meta;
        self.primary == primary
            && self.shift == shift
            && self.alt == alt
            && self.key.eq_ignore_ascii_case(key)
    }
}

impl fmt::Display for KeyChord {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.display())
    }
}

fn canonical_key(raw: &str) -> String {
    match raw.to_ascii_lowercase().as_str() {
        "esc" => "Escape".into(),
        "enter" | "return" => "Enter".into(),
        "tab" => "Tab".into(),
        "up" => "ArrowUp".into(),
        "down" => "ArrowDown".into(),
        "left" => "ArrowLeft".into(),
        "right" => "ArrowRight".into(),
        "space" => "Space".into(),
        _ if raw.chars().count() == 1 => raw.to_ascii_uppercase(),
        _ => raw.to_owned(),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ShortcutParseError {
    MissingKey,
    InvalidKey(String),
}

impl fmt::Display for ShortcutParseError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            ShortcutParseError::MissingKey => write!(f, "shortcut has no key"),
            ShortcutParseError::InvalidKey(key) => write!(f, "invalid shortcut key: {key}"),
        }
    }
}

/// One active keyboard shortcut.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShortcutSpec {
    pub action: ShortcutAction,
    pub scope: ShortcutScope,
    pub chord: KeyChord,
    /// Optional condition note (`sendMode = editor`, `modal open`, …).
    pub condition: Option<&'static str>,
    /// Whether the shortcut is present on the Keyboard Shortcuts screen.
    pub listed: bool,
}

impl ShortcutSpec {
    pub fn display(&self) -> String {
        self.chord.display()
    }
}

/// Duplicate binding within one scope.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShortcutConflict {
    pub scope: ShortcutScope,
    pub chord: String,
    pub actions: Vec<ShortcutAction>,
}

fn spec(
    action: ShortcutAction,
    scope: ShortcutScope,
    chord: &str,
    condition: Option<&'static str>,
    listed: bool,
) -> ShortcutSpec {
    ShortcutSpec {
        action,
        scope,
        chord: KeyChord::parse(chord).expect("built-in shortcut chords are valid"),
        condition,
        listed,
    }
}

/// All product shortcuts, mirroring the web bindings.
pub fn shortcuts() -> Vec<ShortcutSpec> {
    use ShortcutAction as A;
    use ShortcutScope as S;
    vec![
        spec(A::SearchMessages, S::Global, "Mod+K", None, true),
        spec(
            A::DismissOverlay,
            S::Global,
            "Escape",
            Some("overlay open"),
            true,
        ),
        spec(
            A::ToggleSidebar,
            S::Global,
            "Escape",
            Some("mobile sidebar open"),
            false,
        ),
        spec(
            A::CloseThread,
            S::Global,
            "Escape",
            Some("thread open"),
            false,
        ),
        spec(
            A::CancelReply,
            S::Global,
            "Escape",
            Some("reply target set"),
            false,
        ),
        spec(
            A::SendMessage,
            S::Composer,
            "Enter",
            Some("send mode = enter"),
            true,
        ),
        spec(
            A::SendMessage,
            S::Composer,
            "Mod+Enter",
            Some("send mode = editor"),
            true,
        ),
        spec(A::InsertNewLine, S::Composer, "Shift+Enter", None, true),
        spec(A::Bold, S::MarkdownEditor, "Mod+B", None, true),
        spec(A::Italic, S::MarkdownEditor, "Mod+I", None, true),
        spec(A::InlineCode, S::MarkdownEditor, "Mod+E", None, true),
        spec(A::InsertLink, S::MarkdownEditor, "Mod+K", None, true),
        spec(A::SaveDocument, S::Document, "Mod+S", None, true),
        spec(A::SelectScope1, S::SearchOverlay, "Mod+1", None, false),
        spec(A::SelectScope2, S::SearchOverlay, "Mod+2", None, false),
        spec(A::SelectScope3, S::SearchOverlay, "Mod+3", None, false),
        spec(A::SelectScope4, S::SearchOverlay, "Mod+4", None, false),
        spec(A::SelectScope5, S::SearchOverlay, "Mod+5", None, false),
        spec(A::NextResult, S::SearchOverlay, "ArrowDown", None, false),
        spec(A::PreviousResult, S::SearchOverlay, "ArrowUp", None, false),
        spec(A::OpenResult, S::SearchOverlay, "Enter", None, false),
        spec(A::SearchCycleScope, S::SearchOverlay, "Tab", None, false),
        spec(
            A::ForumNextPost,
            S::Forum,
            "ArrowDown",
            Some("raster focus"),
            false,
        ),
        spec(
            A::ForumPreviousPost,
            S::Forum,
            "ArrowUp",
            Some("raster focus"),
            false,
        ),
    ]
}

/// Detect duplicate chords within the same scope. Multiple actions sharing a
/// chord with different conditions (e.g. Escape dismissal stack) are allowed
/// only when marked by distinct conditions; two unconditional bindings on the
/// same chord are a conflict.
pub fn find_shortcut_conflicts(list: &[ShortcutSpec]) -> Vec<ShortcutConflict> {
    let mut seen: Vec<(ShortcutScope, String, Vec<&ShortcutSpec>)> = Vec::new();
    for entry in list {
        let key = (entry.scope, entry.chord.canonical());
        if let Some((_, _, bucket)) = seen
            .iter_mut()
            .find(|(scope, chord, _)| *scope == key.0 && *chord == key.1)
        {
            bucket.push(entry);
        } else {
            seen.push((key.0, key.1, vec![entry]));
        }
    }
    let mut conflicts = Vec::new();
    for (scope, chord, bucket) in seen {
        if bucket.len() < 2 {
            continue;
        }
        let unconditional = bucket.iter().filter(|s| s.condition.is_none()).count();
        let mut conditions = BTreeSet::new();
        for item in &bucket {
            if let Some(condition) = item.condition {
                conditions.insert(condition);
            }
        }
        let duplicate_condition = conditions.len() != bucket.len() - unconditional;
        if unconditional > 1
            || duplicate_condition
            || (unconditional == 1 && !conditions.is_empty())
        {
            conflicts.push(ShortcutConflict {
                scope,
                chord,
                actions: bucket.iter().map(|s| s.action).collect(),
            });
        }
    }
    conflicts
}

/// Look up the action for an event in a scope. Global fallbacks are consulted
/// after the specific scope.
pub fn resolve_shortcut(
    scope: ShortcutScope,
    key: &str,
    ctrl: bool,
    meta: bool,
    shift: bool,
    alt: bool,
) -> Option<ShortcutAction> {
    let list = shortcuts();
    list.iter()
        .find(|s| s.scope == scope && s.chord.matches_key(key, ctrl, meta, shift, alt))
        .or_else(|| {
            if scope == ShortcutScope::Global {
                None
            } else {
                list.iter().find(|s| {
                    s.scope == ShortcutScope::Global
                        && s.chord.matches_key(key, ctrl, meta, shift, alt)
                        && s.action != ShortcutAction::SearchMessages
                })
            }
        })
        .map(|s| s.action)
}

/// Composer send decision matching web `lib/send-strategy.ts`.
pub fn should_send_on_key(
    send_mode: crate::appearance::SendModeId,
    key: &str,
    shift: bool,
    ctrl: bool,
    meta: bool,
    is_composing: bool,
) -> bool {
    if !key.eq_ignore_ascii_case("Enter") || is_composing {
        return false;
    }
    match send_mode {
        crate::appearance::SendModeId::Enter => !shift,
        crate::appearance::SendModeId::Editor => ctrl || meta,
    }
}
