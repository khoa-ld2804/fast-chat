//! Pure Markdown textarea formatting helpers (parity with
//! `clients/web/src/core/documents/editor.ts`). Selections are byte offsets
//! clamped to UTF-8 code point boundaries.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MarkdownFormatAction {
    Bold,
    Italic,
    InlineCode,
    CodeBlock,
    Link,
    Quote,
    BulletList,
    NumberedList,
}

impl MarkdownFormatAction {
    pub const TOOLBAR: [MarkdownFormatAction; 8] = [
        MarkdownFormatAction::Bold,
        MarkdownFormatAction::Italic,
        MarkdownFormatAction::InlineCode,
        MarkdownFormatAction::Link,
        MarkdownFormatAction::Quote,
        MarkdownFormatAction::CodeBlock,
        MarkdownFormatAction::BulletList,
        MarkdownFormatAction::NumberedList,
    ];

    pub const fn label(self) -> &'static str {
        match self {
            MarkdownFormatAction::Bold => "Bold",
            MarkdownFormatAction::Italic => "Italic",
            MarkdownFormatAction::InlineCode => "Code",
            MarkdownFormatAction::Link => "Link",
            MarkdownFormatAction::Quote => "Quote",
            MarkdownFormatAction::CodeBlock => "Code block",
            MarkdownFormatAction::BulletList => "Bullet list",
            MarkdownFormatAction::NumberedList => "Numbered list",
        }
    }

    pub const fn glyph(self) -> &'static str {
        match self {
            MarkdownFormatAction::Bold => "B",
            MarkdownFormatAction::Italic => "I",
            MarkdownFormatAction::InlineCode => "`",
            MarkdownFormatAction::Link => "↗",
            MarkdownFormatAction::Quote => "❝",
            MarkdownFormatAction::CodeBlock => "{ }",
            MarkdownFormatAction::BulletList => "•",
            MarkdownFormatAction::NumberedList => "1.",
        }
    }

    pub const fn shortcut(self) -> Option<&'static str> {
        match self {
            MarkdownFormatAction::Bold => Some("Ctrl/Cmd+B"),
            MarkdownFormatAction::Italic => Some("Ctrl/Cmd+I"),
            MarkdownFormatAction::InlineCode => Some("Ctrl/Cmd+E"),
            MarkdownFormatAction::Link => Some("Ctrl/Cmd+K"),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MarkdownFormatResult {
    pub value: String,
    pub selection_start: usize,
    pub selection_end: usize,
}

fn clamp_selection(source: &str, start: usize, end: usize) -> (usize, usize) {
    let mut a = start.min(source.len());
    let mut b = end.min(source.len());
    while a > 0 && !source.is_char_boundary(a) {
        a -= 1;
    }
    while b > 0 && !source.is_char_boundary(b) {
        b -= 1;
    }
    if a <= b { (a, b) } else { (b, a) }
}

fn wrap(
    source: &str,
    from: usize,
    to: usize,
    before: &str,
    after: &str,
    placeholder: &str,
) -> MarkdownFormatResult {
    let selected = &source[from..to];
    // Toggle off when the selection is already wrapped.
    if !selected.is_empty()
        && from >= before.len()
        && to + after.len() <= source.len()
        && &source[from - before.len()..from] == before
        && &source[to..to + after.len()] == after
    {
        let start_new = from - before.len();
        let value = format!(
            "{}{}{}",
            &source[..start_new],
            selected,
            &source[to + after.len()..]
        );
        return MarkdownFormatResult {
            value,
            selection_start: start_new,
            selection_end: start_new + selected.len(),
        };
    }
    let inner = if selected.is_empty() {
        placeholder
    } else {
        selected
    };
    let value = format!(
        "{}{}{}{}{}",
        &source[..from],
        before,
        inner,
        after,
        &source[to..]
    );
    let inner_start = from + before.len();
    MarkdownFormatResult {
        value,
        selection_start: inner_start,
        selection_end: inner_start + inner.len(),
    }
}

fn prefix_lines(
    source: &str,
    from: usize,
    to: usize,
    prefix_for: impl Fn(usize) -> String,
    strip_prefix: impl Fn(&str) -> bool,
) -> MarkdownFormatResult {
    let line_start = source[..from].rfind('\n').map(|i| i + 1).unwrap_or(0);
    let line_end = source[to..]
        .find('\n')
        .map(|i| to + i)
        .unwrap_or(source.len());
    let segment = &source[line_start..line_end];
    let lines: Vec<&str> = segment.split('\n').collect();
    let all_prefixed = !lines.is_empty() && lines.iter().all(|line| strip_prefix(line));
    let next_lines: Vec<String> = lines
        .iter()
        .enumerate()
        .map(|(index, line)| {
            if all_prefixed {
                strip_one_prefix(line).to_owned()
            } else if line.is_empty() {
                String::new()
            } else {
                format!("{}{}", prefix_for(index), line)
            }
        })
        .collect();
    let next_segment = next_lines.join("\n");
    let delta = next_segment.len() as isize - segment.len() as isize;
    let value = format!(
        "{}{}{}",
        &source[..line_start],
        next_segment,
        &source[line_end..]
    );
    let shift = |pos: usize| -> usize {
        if delta >= 0 {
            pos + delta as usize
        } else {
            pos.saturating_sub((-delta) as usize)
        }
    };
    MarkdownFormatResult {
        value,
        selection_start: shift(from).min(source.len() + delta.max(0) as usize),
        selection_end: shift(to).min(source.len() + delta.max(0) as usize),
    }
}

fn strip_one_prefix(line: &str) -> &str {
    if let Some(rest) = line.strip_prefix("> ") {
        return rest;
    }
    if let Some(rest) = line.strip_prefix(">") {
        return rest;
    }
    if let Some(rest) = line
        .strip_prefix("- ")
        .or_else(|| line.strip_prefix("* "))
        .or_else(|| line.strip_prefix("+ "))
    {
        return rest;
    }
    if let Some(dot) = line.find(". ") {
        if dot > 0 && line[..dot].bytes().all(|b| b.is_ascii_digit()) {
            return &line[dot + 2..];
        }
    }
    line
}

fn has_quote_prefix(line: &str) -> bool {
    line.starts_with("> ")
}

fn has_bullet_prefix(line: &str) -> bool {
    line.starts_with("- ") || line.starts_with("* ") || line.starts_with("+ ")
}

fn has_numbered_prefix(line: &str) -> bool {
    if let Some(dot) = line.find(". ") {
        dot > 0 && line[..dot].bytes().all(|b| b.is_ascii_digit())
    } else {
        false
    }
}

/// Applies one toolbar action to the textarea source of truth.
pub fn apply_markdown_format(
    source: &str,
    selection_start: usize,
    selection_end: usize,
    action: MarkdownFormatAction,
) -> MarkdownFormatResult {
    let (start, end) = clamp_selection(source, selection_start, selection_end);
    match action {
        MarkdownFormatAction::Bold => wrap(source, start, end, "**", "**", "bold text"),
        MarkdownFormatAction::Italic => wrap(source, start, end, "*", "*", "italic text"),
        MarkdownFormatAction::InlineCode => wrap(source, start, end, "`", "`", "code"),
        MarkdownFormatAction::Link => {
            let selected = &source[start..end];
            let label = if selected.is_empty() {
                "link text"
            } else {
                selected
            };
            let before = "[";
            let middle = "](";
            let url = "https://";
            let insertion = format!("{before}{label}{middle}{url})");
            let value = format!("{}{}{}", &source[..start], insertion, &source[end..]);
            let url_start = start + before.len() + label.len() + middle.len();
            MarkdownFormatResult {
                value,
                selection_start: url_start,
                selection_end: url_start + url.len(),
            }
        }
        MarkdownFormatAction::CodeBlock => {
            let selected = &source[start..end];
            let inner = if selected.is_empty() {
                "code"
            } else {
                selected
            };
            let lead = if start > 0 && !source[..start].ends_with('\n') {
                "\n"
            } else {
                ""
            };
            let trail = if end < source.len() && !source[end..].starts_with('\n') {
                "\n"
            } else {
                ""
            };
            let block = format!("```\n{inner}\n```");
            let value = format!("{}{lead}{block}{trail}{}", &source[..start], &source[end..]);
            let inner_start = start + lead.len() + 4;
            MarkdownFormatResult {
                value,
                selection_start: inner_start,
                selection_end: inner_start + inner.len(),
            }
        }
        MarkdownFormatAction::Quote => {
            prefix_lines(source, start, end, |_| "> ".to_owned(), has_quote_prefix)
        }
        MarkdownFormatAction::BulletList => {
            prefix_lines(source, start, end, |_| "- ".to_owned(), has_bullet_prefix)
        }
        MarkdownFormatAction::NumberedList => prefix_lines(
            source,
            start,
            end,
            |index| format!("{}. ", index + 1),
            has_numbered_prefix,
        ),
    }
}

/// Keyboard shortcut → formatting action (Ctrl or ⌘ + key, Alt excluded).
pub fn format_shortcut_for(
    ctrl_key: bool,
    meta_key: bool,
    alt_key: bool,
    shift_key: bool,
    key: &str,
) -> Option<MarkdownFormatAction> {
    if (!ctrl_key && !meta_key) || alt_key {
        return None;
    }
    let key = key.to_ascii_lowercase();
    if shift_key && key != "k" {
        return None;
    }
    match key.as_str() {
        "b" => Some(MarkdownFormatAction::Bold),
        "i" => Some(MarkdownFormatAction::Italic),
        "e" => Some(MarkdownFormatAction::InlineCode),
        "k" => Some(MarkdownFormatAction::Link),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wraps_and_toggles_bold() {
        let r = apply_markdown_format("hello world", 6, 11, MarkdownFormatAction::Bold);
        assert_eq!(r.value, "hello **world**");
        assert_eq!(&r.value[r.selection_start..r.selection_end], "world");
        let back = apply_markdown_format(
            &r.value,
            r.selection_start,
            r.selection_end,
            MarkdownFormatAction::Bold,
        );
        assert_eq!(back.value, "hello world");
        assert_eq!(
            &back.value[back.selection_start..back.selection_end],
            "world"
        );
    }

    #[test]
    fn inline_code_empty_selection_uses_placeholder() {
        let r = apply_markdown_format("a  b", 2, 2, MarkdownFormatAction::InlineCode);
        assert_eq!(r.value, "a `code` b");
        assert_eq!(&r.value[r.selection_start..r.selection_end], "code");
    }

    #[test]
    fn lists_prefix_and_unprefix_lines() {
        let r = apply_markdown_format("one\ntwo", 0, 7, MarkdownFormatAction::BulletList);
        assert_eq!(r.value, "- one\n- two");
        let back = apply_markdown_format(
            &r.value,
            r.selection_start,
            r.selection_end,
            MarkdownFormatAction::BulletList,
        );
        assert_eq!(back.value, "one\ntwo");
        let n = apply_markdown_format("a\nb", 0, 3, MarkdownFormatAction::NumberedList);
        assert_eq!(n.value, "1. a\n2. b");
    }

    #[test]
    fn code_block_adds_boundary_newlines_and_link_selects_url() {
        let code = apply_markdown_format("abcd", 1, 3, MarkdownFormatAction::CodeBlock);
        assert_eq!(code.value, "a\n```\nbc\n```\nd");
        assert_eq!(&code.value[code.selection_start..code.selection_end], "bc");

        let link = apply_markdown_format("see docs", 4, 8, MarkdownFormatAction::Link);
        assert_eq!(link.value, "see [docs](https://)");
        assert_eq!(
            &link.value[link.selection_start..link.selection_end],
            "https://"
        );
    }

    #[test]
    fn shortcuts() {
        assert_eq!(
            format_shortcut_for(true, false, false, false, "b"),
            Some(MarkdownFormatAction::Bold)
        );
        assert_eq!(
            format_shortcut_for(false, true, false, true, "K"),
            Some(MarkdownFormatAction::Link)
        );
        assert_eq!(format_shortcut_for(true, false, true, false, "b"), None);
        assert_eq!(format_shortcut_for(true, false, false, true, "B"), None);
    }
}
