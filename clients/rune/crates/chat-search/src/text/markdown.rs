//! Lightweight Markdown flattening for indexing and snippets.

/// Flattens common Markdown into readable plain text for indexing/snippets.
/// Mirrors the web client's lightweight regex pass without a regex dependency.
pub fn plain_text_from_markdown(markdown: &str) -> String {
    let mut out = String::with_capacity(markdown.len());
    for raw_line in markdown.lines() {
        let mut line = raw_line.trim_start();
        // Strip heading / blockquote / list markers.
        let trimmed = line.trim_start_matches('#').trim_start();
        if trimmed.len() != line.len() && line.starts_with('#') {
            line = trimmed;
        }
        if let Some(rest) = line.strip_prefix('>') {
            line = rest.trim_start();
        } else if let Some(rest) = strip_list_prefix(line) {
            line = rest;
        }
        if !out.is_empty() && !out.ends_with(' ') {
            out.push(' ');
        }
        out.push_str(line);
    }
    let flattened = strip_inline_markdown(&out);
    flattened.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn strip_list_prefix(line: &str) -> Option<&str> {
    if let Some(rest) = line
        .strip_prefix("- ")
        .or_else(|| line.strip_prefix("* "))
        .or_else(|| line.strip_prefix("+ "))
    {
        return Some(rest);
    }
    let bytes = line.as_bytes();
    let mut i = 0;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i > 0 && line[i..].starts_with(". ") {
        return Some(&line[i + 2..]);
    }
    None
}

fn strip_inline_markdown(input: &str) -> String {
    // Fenced code markers become spaces; inline code keeps its content.
    let mut no_fences = String::with_capacity(input.len());
    let mut in_fence = false;
    for segment in input.split("```") {
        if in_fence {
            // Language tag up to first whitespace on opening fence.
            let mut rest = segment;
            if let Some(pos) = rest.find(char::is_whitespace) {
                rest = &rest[pos..];
            } else {
                rest = "";
            }
            no_fences.push(' ');
            no_fences.push_str(rest);
        } else {
            no_fences.push_str(segment);
        }
        in_fence = !in_fence;
    }
    let no_code = no_fences.replace('`', "");
    let no_images = rewrite_links(&no_code, true);
    let no_links = rewrite_links(&no_images, false);
    let mut out = String::with_capacity(no_links.len());
    let chars: Vec<char> = no_links.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        let ch = chars[i];
        if ch == '<' {
            // Only strip balanced `<...>` inline HTML spans; an unclosed `<`
            // (e.g. "a < b") stays literal instead of hiding the rest.
            if let Some(rel) = chars[i + 1..].iter().position(|c| *c == '>') {
                let inner = &chars[i + 1..i + 1 + rel];
                if !inner.iter().any(|c| *c == '<' || *c == '\n') {
                    out.push(' ');
                    i += rel + 2;
                    continue;
                }
            }
            out.push('<');
            i += 1;
            continue;
        }
        if matches!(ch, '*' | '_' | '~') {
            i += 1;
            continue;
        }
        out.push(ch);
        i += 1;
    }
    out
}

/// Replaces `![alt](url)` or `[label](url)` with the alt/label.
fn rewrite_links(input: &str, images: bool) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(open) = rest.find('[') {
        let is_image = images && open > 0 && rest[..open].ends_with('!');
        if images != is_image {
            out.push_str(&rest[..=open]);
            rest = &rest[open + 1..];
            continue;
        }
        let start = if is_image { open - 1 } else { open };
        let Some(close) = rest[open..].find(']').map(|i| open + i) else {
            out.push_str(rest);
            rest = "";
            break;
        };
        let after = &rest[close + 1..];
        if !after.starts_with('(') {
            out.push_str(&rest[..=open]);
            rest = &rest[open + 1..];
            continue;
        }
        let Some(paren) = after.find(')') else {
            out.push_str(rest);
            rest = "";
            break;
        };
        out.push_str(&rest[..start]);
        out.push_str(&rest[open + 1..close]);
        rest = &after[paren + 1..];
    }
    out.push_str(rest);
    out
}
