use crate::MAX_BLOCK_DEPTH;
use crate::ast::{Block, Inline, ListItem, MarkdownDocument};
use crate::inline::parse_inlines;
use crate::util::{head_at, tail_at};

fn is_hr(line: &str) -> bool {
    let trimmed = line.trim_start_matches(' ');
    if line.len() - trimmed.len() > 3 {
        return false;
    }
    let compact: String = trimmed
        .chars()
        .filter(|c| !matches!(c, ' ' | '\t'))
        .collect();
    if compact.len() < 3 {
        return false;
    }
    let Some(first) = compact.chars().next() else {
        return false;
    };
    matches!(first, '*' | '-' | '_') && compact.chars().all(|c| c == first)
}

fn parse_heading(line: &str) -> Option<(u8, String)> {
    let trimmed = line.trim_start_matches(' ');
    if line.len() - trimmed.len() > 3 {
        return None;
    }
    let hashes = trimmed.chars().take_while(|c| *c == '#').count();
    if hashes == 0 || hashes > 6 {
        return None;
    }
    let rest = tail_at(trimmed, hashes);
    if !rest.is_empty() && !rest.starts_with(' ') && !rest.starts_with('\t') {
        return None;
    }
    let mut content = rest.trim().to_owned();
    // Strip optional closing sequence of # preceded by space.
    let without_trailing = content.trim_end_matches('#').trim_end();
    if without_trailing.len() != content.len() {
        let trailing_count = content.len() - content.trim_end_matches('#').len();
        let before = head_at(&content, content.len().saturating_sub(trailing_count));
        if before.ends_with(' ') || before.ends_with('\t') || before.is_empty() {
            content = before.trim_end().to_owned();
        }
    }
    Some((hashes as u8, content))
}

fn fence_open(line: &str) -> Option<(char, usize, Option<String>, usize)> {
    let trimmed = line.trim_start_matches(' ');
    let indent = line.len() - trimmed.len();
    if indent > 3 {
        return None;
    }
    let first = trimmed.chars().next()?;
    if first != '`' && first != '~' {
        return None;
    }
    let count = trimmed.chars().take_while(|c| *c == first).count();
    if count < 3 {
        return None;
    }
    let info = tail_at(trimmed, count).trim();
    if first == '`' && info.contains('`') {
        return None;
    }
    let lang = info.split_whitespace().next().map(|s| s.to_owned());
    Some((first, count, lang, indent))
}

fn is_fence_close(line: &str, fence_char: char, fence_len: usize) -> bool {
    let trimmed = line.trim_start_matches(' ');
    if line.len() - trimmed.len() > 3 {
        return false;
    }
    let count = trimmed.chars().take_while(|c| *c == fence_char).count();
    count >= fence_len && tail_at(trimmed, count).trim().is_empty()
}

fn strip_hr_indent(line: &str) -> &str {
    line.strip_prefix("   ")
        .or_else(|| line.strip_prefix("  "))
        .or_else(|| line.strip_prefix(' '))
        .unwrap_or(line)
}

fn list_marker(line: &str) -> Option<(usize, bool, u32, String)> {
    let rest = line.trim_start_matches(' ');
    let indent = line.len() - rest.len();
    if rest.len() >= 2 {
        let b = rest.as_bytes();
        if matches!(b[0], b'-' | b'*' | b'+') && (b[1] == b' ' || b[1] == b'\t') {
            let content = tail_at(rest, 2).to_owned();
            if content.trim().is_empty() && b[1] == b' ' && rest.len() == 2 {
                return Some((indent, false, 1, content));
            }
            return Some((indent, false, 1, content));
        }
    }
    let digits: String = rest.chars().take_while(|c| c.is_ascii_digit()).collect();
    if !digits.is_empty() && digits.len() <= 9 {
        let after = tail_at(rest, digits.len());
        if after.starts_with('.') || after.starts_with(')') {
            let body = tail_at(after, 1);
            if body.is_empty() || body.starts_with(' ') || body.starts_with('\t') {
                let content = if body.is_empty() {
                    String::new()
                } else {
                    tail_at(body, 1).to_owned()
                };
                let number = digits.parse::<u32>().unwrap_or(1);
                return Some((indent, true, number, content));
            }
        }
    }
    None
}

fn is_block_start(line: &str) -> bool {
    fence_open(line).is_some()
        || parse_heading(line).is_some()
        || is_hr(line)
        || {
            let trimmed = line.trim_start_matches(' ');
            line.len() - trimmed.len() <= 3 && trimmed.starts_with('>')
        }
        || list_marker(line).is_some()
}

fn parse_blocks(lines: &[String], block_depth: usize) -> Vec<Block> {
    if block_depth >= MAX_BLOCK_DEPTH {
        let text = lines.join("\n");
        let text = text.trim();
        if text.is_empty() {
            return Vec::new();
        }
        return vec![Block::Paragraph {
            inlines: vec![Inline::Text(text.to_owned())],
        }];
    }
    let mut blocks = Vec::new();
    let mut i = 0usize;
    while i < lines.len() {
        let line = &lines[i];
        if line.trim().is_empty() {
            i += 1;
            continue;
        }
        if let Some((fence_char, fence_len, lang, indent)) = fence_open(line) {
            i += 1;
            let mut code_lines = Vec::new();
            while i < lines.len() {
                if is_fence_close(&lines[i], fence_char, fence_len) {
                    i += 1;
                    break;
                }
                let current = &lines[i];
                let leading = current.len() - current.trim_start_matches(' ').len();
                let stripped = if indent <= leading {
                    tail_at(current, indent)
                } else {
                    current.as_str()
                };
                code_lines.push(stripped.to_owned());
                i += 1;
            }
            blocks.push(Block::Code {
                lang,
                code: code_lines.join("\n"),
            });
            continue;
        }
        if let Some((level, content)) = parse_heading(line) {
            blocks.push(Block::Heading {
                level,
                inlines: parse_inlines(&content, 0),
            });
            i += 1;
            continue;
        }
        if is_hr(line) {
            blocks.push(Block::ThematicBreak);
            i += 1;
            continue;
        }
        {
            let trimmed = line.trim_start_matches(' ');
            if line.len() - trimmed.len() <= 3 && trimmed.starts_with('>') {
                let mut quote_lines = Vec::new();
                while i < lines.len() {
                    let current = &lines[i];
                    let t = current.trim_start_matches(' ');
                    if current.len() - t.len() <= 3 && t.starts_with('>') {
                        let body = tail_at(t, 1);
                        quote_lines.push(body.strip_prefix(' ').unwrap_or(body).to_owned());
                        i += 1;
                    } else if current.trim().is_empty() {
                        break;
                    } else {
                        quote_lines.push(current.clone());
                        i += 1;
                    }
                }
                blocks.push(Block::Blockquote {
                    blocks: parse_blocks(&quote_lines, block_depth + 1),
                });
                continue;
            }
        }
        if let Some((indent, ordered, start, _)) = list_marker(line) {
            let mut items: Vec<ListItem> = Vec::new();
            while i < lines.len() {
                let Some((item_indent, item_ordered, _, first_content)) = list_marker(&lines[i])
                else {
                    break;
                };
                if item_indent != indent || item_ordered != ordered {
                    break;
                }
                let mut item_lines = vec![first_content];
                i += 1;
                while i < lines.len() {
                    let current = &lines[i];
                    if current.trim().is_empty() {
                        break;
                    }
                    if let Some((next_indent, next_ordered, _, _)) = list_marker(current) {
                        if next_indent == indent && next_ordered == ordered {
                            break;
                        }
                    }
                    if is_block_start(current)
                        && current.len() - current.trim_start_matches(' ').len() <= indent
                    {
                        break;
                    }
                    let leading = current.len() - current.trim_start_matches(' ').len();
                    let trim = (indent + 2).min(leading);
                    item_lines.push(tail_at(current, trim).to_owned());
                    i += 1;
                }
                items.push(ListItem {
                    blocks: parse_blocks(&item_lines, block_depth + 1),
                });
                // Skip a single blank line between loose items of the same list.
                if i < lines.len() && lines[i].trim().is_empty() {
                    if let Some(next) = lines.get(i + 1) {
                        if let Some((next_indent, next_ordered, _, _)) = list_marker(next) {
                            if next_indent == indent && next_ordered == ordered {
                                i += 1;
                                continue;
                            }
                        }
                    }
                }
            }
            blocks.push(Block::List {
                ordered,
                start,
                items,
            });
            continue;
        }
        // Paragraph.
        let mut paragraph = Vec::new();
        while i < lines.len() {
            let current = &lines[i];
            if current.trim().is_empty() {
                break;
            }
            if !paragraph.is_empty() && is_block_start(current) {
                break;
            }
            paragraph.push(strip_hr_indent(current).trim_end().to_owned());
            i += 1;
        }
        let text_source = paragraph.join("\n");
        blocks.push(Block::Paragraph {
            inlines: parse_inlines(text_source.trim(), 0),
        });
    }
    blocks
}

/// Parses markdown source into a safe AST. The full input is parsed without
/// silent truncation; callers validate surface-specific byte limits first.
pub fn parse_markdown(source: &str) -> MarkdownDocument {
    let normalized = source.replace("\r\n", "\n").replace('\r', "\n");
    let lines: Vec<String> = normalized.split('\n').map(|line| line.to_owned()).collect();
    MarkdownDocument {
        blocks: parse_blocks(&lines, 0),
    }
}
