use crate::MAX_INLINE_DEPTH;
use crate::ast::{Inline, LinkClassification};
use crate::link::{classify_link, emoji_for};
use crate::util::{span_at, tail_at};

fn push_text(out: &mut Vec<Inline>, chunk: &str) {
    if chunk.is_empty() {
        return;
    }
    if let Some(Inline::Text(last)) = out.last_mut() {
        last.push_str(chunk);
    } else {
        out.push(Inline::Text(chunk.to_owned()));
    }
}

fn is_escapable(c: char) -> bool {
    "\\`*_{}[]()#+-.!~|<>".contains(c)
}

fn find_code_span(source: &str, start: usize) -> Option<(usize, String)> {
    let bytes = source.as_bytes();
    let mut ticks = 0;
    while start + ticks < bytes.len() && bytes[start + ticks] == b'`' {
        ticks += 1;
    }
    let mut search = start + ticks;
    while search < bytes.len() {
        let Some(rel) = source.get(search..).and_then(|s| s.find('`')) else {
            return None;
        };
        let run_start = search + rel;
        let mut run = 0;
        while source.as_bytes().get(run_start + run) == Some(&b'`') {
            run += 1;
        }
        if run == ticks {
            let mut inner = span_at(source, start + ticks, run_start).replace('\n', " ");
            if inner.len() >= 2
                && inner.starts_with(' ')
                && inner.ends_with(' ')
                && !inner.trim().is_empty()
                && let Some(trimmed) = inner.strip_prefix(' ').and_then(|s| s.strip_suffix(' '))
            {
                inner = trimmed.to_owned();
            }
            return Some((run_start + run, inner));
        }
        search = run_start + run;
    }
    None
}

fn find_closing_bracket(source: &str, open: usize) -> Option<usize> {
    let mut depth = 0usize;
    for (offset, ch) in source.get(open..)?.char_indices() {
        match ch {
            '[' => depth += 1,
            ']' => {
                if depth == 0 {
                    return None;
                }
                depth -= 1;
                if depth == 0 {
                    return Some(open + offset);
                }
            }
            '\\' => {}
            _ => {}
        }
    }
    None
}

fn find_closing_paren(source: &str, open: usize) -> Option<usize> {
    let mut depth = 0usize;
    for (offset, ch) in source.get(open..)?.char_indices() {
        match ch {
            '(' => depth += 1,
            ')' => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    return Some(open + offset);
                }
            }
            _ => {}
        }
    }
    None
}

pub(crate) fn parse_inlines(source: &str, depth: usize) -> Vec<Inline> {
    let mut out: Vec<Inline> = Vec::new();
    let mut buffer = String::new();
    let mut i = 0usize;
    let len = source.len();
    let flush = |buffer: &mut String, out: &mut Vec<Inline>| {
        if !buffer.is_empty() {
            push_text(out, buffer);
            buffer.clear();
        }
    };
    while i < len {
        let Some(ch) = source.get(i..).and_then(|s| s.chars().next()) else {
            break;
        };
        let ch_len = ch.len_utf8();

        if ch == '\n' {
            flush(&mut buffer, &mut out);
            out.push(Inline::Break);
            i += 1;
            continue;
        }
        if ch == '\\' {
            if let Some(next) = tail_at(source, i + 1).chars().next() {
                if is_escapable(next) {
                    buffer.push(next);
                    i += 1 + next.len_utf8();
                    continue;
                }
            }
            buffer.push('\\');
            i += 1;
            continue;
        }
        if ch == '`' {
            if let Some((end, code)) = find_code_span(source, i) {
                flush(&mut buffer, &mut out);
                out.push(Inline::Code(code));
                i = end;
                continue;
            }
            let mut run = 0;
            while source.as_bytes().get(i + run) == Some(&b'`') {
                run += 1;
            }
            buffer.push_str(span_at(source, i, i + run));
            i += run;
            continue;
        }
        if ch == '!' && tail_at(source, i + 1).starts_with('[') {
            // Images are outside the v1 subset; keep syntax literal.
            buffer.push('!');
            i += 1;
            continue;
        }
        if ch == '[' {
            if let Some(close_bracket) = find_closing_bracket(source, i) {
                let after = close_bracket + 1;
                if tail_at(source, after).starts_with('(') {
                    if let Some(close_paren) = find_closing_paren(source, after) {
                        let label_raw = span_at(source, i + 1, close_bracket);
                        let target = span_at(source, after + 1, close_paren);
                        match classify_link(target) {
                            LinkClassification::Link { href, safety } => {
                                flush(&mut buffer, &mut out);
                                let children = if depth < MAX_INLINE_DEPTH && label_raw.len() <= 512
                                {
                                    parse_inlines(label_raw, depth + 1)
                                } else {
                                    vec![Inline::Text(label_raw.to_owned())]
                                };
                                let label = if label_raw.is_empty() {
                                    href.clone()
                                } else {
                                    label_raw.to_owned()
                                };
                                out.push(Inline::Link {
                                    href,
                                    safety,
                                    children,
                                    label,
                                });
                                i = close_paren + 1;
                                continue;
                            }
                            LinkClassification::Blocked { .. } => {
                                // Keep blocked links visible as literal markdown text.
                                buffer.push_str(span_at(source, i, close_paren + 1));
                                i = close_paren + 1;
                                continue;
                            }
                        }
                    }
                }
            }
            buffer.push('[');
            i += 1;
            continue;
        }
        if (ch == '*' || ch == '_' || ch == '~') && depth < MAX_INLINE_DEPTH {
            let is_tilde = ch == '~';
            let double =
                is_tilde || (i + ch_len < len && tail_at(source, i + ch_len).starts_with(ch));
            let delim = if is_tilde {
                "~~"
            } else if double {
                if ch == '*' { "**" } else { "__" }
            } else if ch == '*' {
                "*"
            } else {
                "_"
            };
            if tail_at(source, i).starts_with(delim) {
                let inner_start = i + delim.len();
                if let Some(rel) = tail_at(source, inner_start).find(delim) {
                    let inner_end = inner_start + rel;
                    if inner_end > inner_start {
                        let inner = span_at(source, inner_start, inner_end);
                        if !inner.contains('\n') || delim != "*" {
                            flush(&mut buffer, &mut out);
                            let children = parse_inlines(inner, depth + 1);
                            out.push(if is_tilde {
                                Inline::Strikethrough(children)
                            } else if delim.len() == 2 {
                                Inline::Strong(children)
                            } else {
                                Inline::Emphasis(children)
                            });
                            i = inner_end + delim.len();
                            continue;
                        }
                    }
                }
            }
        }
        if ch == '@' && depth < MAX_INLINE_DEPTH {
            let rest = tail_at(source, i + 1);
            let mut end = 0;
            for (offset, c) in rest.char_indices() {
                if c.is_alphanumeric() || c == '_' || c == '-' || c == '.' {
                    end = offset + c.len_utf8();
                } else {
                    break;
                }
            }
            if end > 0 {
                flush(&mut buffer, &mut out);
                out.push(Inline::Mention(span_at(source, i, i + 1 + end).to_owned()));
                i += 1 + end;
                continue;
            }
        }
        if ch == '#' && depth < MAX_INLINE_DEPTH {
            let rest = tail_at(source, i + 1);
            let mut end = 0;
            for (offset, c) in rest.char_indices() {
                if c.is_alphanumeric() || c == '_' || c == '-' {
                    end = offset + c.len_utf8();
                } else {
                    break;
                }
            }
            if end > 0 {
                flush(&mut buffer, &mut out);
                out.push(Inline::Channel(span_at(source, i, i + 1 + end).to_owned()));
                i += 1 + end;
                continue;
            }
        }
        if ch == ':' && depth < MAX_INLINE_DEPTH {
            let rest = tail_at(source, i + 1);
            if let Some(rel) = rest.find(':') {
                let code = span_at(rest, 0, rel);
                let valid = !code.is_empty()
                    && code.len() <= 32
                    && code
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'+' | b'-'));
                if valid {
                    if let Some(emoji) = emoji_for(code) {
                        flush(&mut buffer, &mut out);
                        out.push(Inline::Emoji {
                            shortcode: code.to_owned(),
                            text: emoji.to_owned(),
                        });
                        i += 1 + rel + 1;
                        continue;
                    }
                }
            }
        }
        buffer.push(ch);
        i += ch_len;
    }
    flush(&mut buffer, &mut out);
    out
}
