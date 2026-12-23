//! Search query contract: validation, cursor codec, query clause parsing and
//! mapping to `chat.v1.SearchMessagesRequest` (docs/10 §3.12).

use chat_proto::v1;

use crate::error::SearchError;
use crate::model::{DEFAULT_LIMIT, MAX_LIMIT, MAX_QUERY_RUNES, SearchFilter, SearchMode};
use crate::text::{fold_text, tokenize_query};

/// Defensive cap on opaque cursor length (accepted cursor payloads are
/// `o:<offset>`, so anything near this is malformed anyway).
pub const MAX_CURSOR_LEN: usize = 512;

/// A single clause in the query language understood locally.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QueryClause {
    /// A folded keyword token (matched as a folded substring with word-aware
    /// scoring, mirroring the web local index).
    Keyword(String),
    /// A folded quoted phrase (must occur contiguously in the same field).
    Phrase(String),
}

/// Parsed form of a raw query for local ranking/highlighting.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct ParsedQuery {
    /// Trimmed contract-valid query string sent to the backend.
    pub raw: String,
    /// Folded unique tokens for highlighting (`tokenize_query`).
    pub terms: Vec<String>,
    /// Keywords and quoted phrases in input order.
    pub clauses: Vec<QueryClause>,
    /// Folded quoted phrases only.
    pub phrases: Vec<String>,
}

impl ParsedQuery {
    pub fn is_empty(&self) -> bool {
        self.clauses.is_empty() && self.terms.is_empty()
    }

    /// True when the clauses satisfy `mode` given which clauses matched.
    pub fn accepts(&self, mode: SearchMode, matched: usize) -> bool {
        match mode {
            SearchMode::All => matched == self.clauses.len(),
            SearchMode::Any => matched > 0,
        }
    }
}

/// Trim and enforce the query contract: non-empty, ≤256 Unicode runes, no
/// NUL/CR/LF. Does not attempt to parse ParadeDB syntax (the backend rejects
/// malformed syntax as `invalid_query`).
pub fn validate_query(raw: &str) -> Result<String, SearchError> {
    let query = raw.trim();
    if query.is_empty() {
        return Err(SearchError::EmptyQuery);
    }
    if query.chars().count() > MAX_QUERY_RUNES {
        return Err(SearchError::QueryTooLong);
    }
    if query.contains(['\0', '\r', '\n']) {
        return Err(SearchError::InvalidQuery(
            "query contains invalid characters".into(),
        ));
    }
    Ok(query.to_owned())
}

/// Limit contract: 0 means default 25; 1..=50 passes; >50 rejected.
pub fn validate_limit(limit: u32) -> Result<u32, SearchError> {
    match limit {
        0 => Ok(DEFAULT_LIMIT),
        1..=MAX_LIMIT => Ok(limit),
        _ => Err(SearchError::InvalidLimit),
    }
}

const B64_ALPHABET: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

fn b64_value(byte: u8) -> Option<u8> {
    match byte {
        b'A'..=b'Z' => Some(byte - b'A'),
        b'a'..=b'z' => Some(byte - b'a' + 26),
        b'0'..=b'9' => Some(byte - b'0' + 52),
        b'-' => Some(62),
        b'_' => Some(63),
        _ => None,
    }
}

/// Encode bytes with base64url (no padding), matching Go's
/// `base64.RawURLEncoding`.
fn base64url_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = u32::from(chunk[0]);
        let b1 = chunk.get(1).copied().map(u32::from);
        let b2 = chunk.get(2).copied().map(u32::from);
        let n = (b0 << 16) | (b1.unwrap_or(0) << 8) | b2.unwrap_or(0);
        out.push(B64_ALPHABET[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_ALPHABET[((n >> 12) & 0x3f) as usize] as char);
        if b1.is_some() {
            out.push(B64_ALPHABET[((n >> 6) & 0x3f) as usize] as char);
        }
        if b2.is_some() {
            out.push(B64_ALPHABET[(n & 0x3f) as usize] as char);
        }
    }
    out
}

fn base64url_decode(input: &str) -> Option<Vec<u8>> {
    let bytes = input.as_bytes();
    if bytes.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity(bytes.len() * 3 / 4);
    let mut i = 0;
    while i + 2 <= bytes.len() {
        let remaining = bytes.len() - i;
        let a = b64_value(bytes[i])?;
        let b = b64_value(bytes[i + 1])?;
        if remaining >= 4 {
            let c = b64_value(bytes[i + 2])?;
            let d = b64_value(bytes[i + 3])?;
            out.push((a << 2) | (b >> 4));
            out.push(((b & 0x0f) << 4) | (c >> 2));
            out.push(((c & 0x03) << 6) | d);
            i += 4;
        } else if remaining == 3 {
            let c = b64_value(bytes[i + 2])?;
            // Low 2 bits of the third char are padding bits and must be 0.
            if c & 0x03 != 0 {
                return None;
            }
            out.push((a << 2) | (b >> 4));
            out.push(((b & 0x0f) << 4) | (c >> 2));
            i += 3;
        } else {
            // Two chars encode one byte; low 4 bits of the second must be 0.
            if b & 0x0f != 0 {
                return None;
            }
            out.push((a << 2) | (b >> 4));
            i += 2;
        }
    }
    Some(out)
}

/// Encode a non-negative offset as the contract cursor
/// `base64url("o:<offset>")` (no padding).
pub fn encode_cursor(offset: usize) -> String {
    base64url_encode(format!("o:{offset}").as_bytes())
}

/// Decode an opaque cursor: empty = offset 0, otherwise base64url of
/// `o:<non-negative decimal offset>`.
pub fn decode_cursor(raw: &str) -> Result<usize, SearchError> {
    if raw.is_empty() {
        return Ok(0);
    }
    if raw.len() > MAX_CURSOR_LEN {
        return Err(SearchError::InvalidCursor);
    }
    let bytes = base64url_decode(raw).ok_or(SearchError::InvalidCursor)?;
    let text = std::str::from_utf8(&bytes).map_err(|_| SearchError::InvalidCursor)?;
    let digits = text.strip_prefix("o:").ok_or(SearchError::InvalidCursor)?;
    if digits.is_empty() || !digits.bytes().all(|b| b.is_ascii_digit()) {
        return Err(SearchError::InvalidCursor);
    }
    let offset = digits
        .parse::<usize>()
        .map_err(|_| SearchError::InvalidCursor)?;
    Ok(offset)
}

/// Request parameters for one search execution (backend + local merge).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SearchRequest {
    pub query: String,
    pub scope: crate::model::GlobalSearchScope,
    pub mode: SearchMode,
    pub filter: SearchFilter,
    /// 0 means contract default 25.
    pub limit: u32,
    /// Opaque cursor from a previous response (empty = first page).
    pub cursor: String,
}

/// Validated request fields ready for an RPC or local execution.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ValidatedRequest {
    pub query: String,
    pub limit: u32,
    pub offset: usize,
    pub cursor: String,
}

/// Validate a [`SearchRequest`] against the contract and return normalized
/// query, effective limit, decoded offset and the cursor to forward.
pub fn validate_request(request: &SearchRequest) -> Result<ValidatedRequest, SearchError> {
    let query = validate_query(&request.query)?;
    let limit = validate_limit(request.limit)?;
    let cursor = request.cursor.trim().to_owned();
    let offset = decode_cursor(&cursor)?;
    Ok(ValidatedRequest {
        query,
        limit,
        offset,
        cursor,
    })
}

/// Convert a [`SearchRequest`] into the proto RPC request. `workspace_id`
/// comes from [`SearchFilter::workspace_id`]; other filters are applied to
/// returned hits client-side because the contract has no fields for them.
pub fn to_proto_request(request: &SearchRequest) -> Result<v1::SearchMessagesRequest, SearchError> {
    let validated = validate_request(request)?;
    let workspace_id = request
        .filter
        .workspace_id
        .as_deref()
        .map(str::trim)
        .unwrap_or("")
        .to_owned();
    Ok(v1::SearchMessagesRequest {
        query: validated.query,
        workspace_id,
        limit: validated.limit,
        cursor: validated.cursor,
    })
}

/// Parse keywords + quoted phrases from a raw query. Best-effort for local
/// matching; backend syntax validation is authoritative for remote searches.
pub fn parse_query(raw: &str) -> ParsedQuery {
    let raw = raw.trim();
    let terms = tokenize_query(raw);
    if raw.is_empty() {
        return ParsedQuery {
            raw: String::new(),
            terms,
            clauses: Vec::new(),
            phrases: Vec::new(),
        };
    }

    let mut clauses = Vec::<QueryClause>::new();
    let mut phrases = Vec::<String>::new();
    let mut plain = String::new();
    let chars: Vec<char> = raw.chars().collect();
    let mut i = 0usize;
    while i < chars.len() {
        if chars[i] == '"' {
            let start = i + 1;
            let mut end = start;
            while end < chars.len() && chars[end] != '"' {
                end += 1;
            }
            if end < chars.len() {
                let phrase_raw: String = chars[start..end].iter().collect();
                let phrase_raw = phrase_raw.split_whitespace().collect::<Vec<_>>().join(" ");
                let folded = fold_text(&phrase_raw);
                let folded = folded.trim().to_owned();
                if !folded.is_empty() {
                    let clause = QueryClause::Phrase(folded.clone());
                    if !clauses.contains(&clause) {
                        clauses.push(clause);
                    }
                    if !phrases.contains(&folded) {
                        phrases.push(folded);
                    }
                }
                i = end + 1;
                continue;
            }
            // Unclosed quote: drop the quote and continue as plain content.
            plain.push(' ');
            i += 1;
            continue;
        }
        plain.push(chars[i]);
        i += 1;
    }

    for token in tokenize_query(&plain) {
        let clause = QueryClause::Keyword(token);
        if !clauses.contains(&clause) {
            clauses.push(clause);
        }
    }

    // A phrase's own words are already excluded from `plain`, but if the
    // phrase contained only punctuation there may be terms left from the raw
    // tokenizer; keep `terms` as highlighting input only.
    ParsedQuery {
        raw: raw.to_owned(),
        terms,
        clauses,
        phrases,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn query_validation_limits() {
        assert_eq!(validate_query("  hello  ").unwrap(), "hello");
        assert_eq!(validate_query(""), Err(SearchError::EmptyQuery));
        assert_eq!(validate_query("   \n"), Err(SearchError::EmptyQuery));
        assert_eq!(
            validate_query(&"a".repeat(256)).unwrap().chars().count(),
            256
        );
        assert_eq!(
            validate_query(&"a".repeat(257)),
            Err(SearchError::QueryTooLong)
        );
        assert!(matches!(
            validate_query("a\nb"),
            Err(SearchError::InvalidQuery(_))
        ));
        assert!(matches!(
            validate_query("a\0b"),
            Err(SearchError::InvalidQuery(_))
        ));
        // 256 Japanese runes fits (bytes are not the limit).
        assert!(validate_query(&"東".repeat(256)).is_ok());
        assert_eq!(
            validate_query(&"東".repeat(257)),
            Err(SearchError::QueryTooLong)
        );
    }

    #[test]
    fn limit_contract() {
        assert_eq!(validate_limit(0), Ok(25));
        assert_eq!(validate_limit(1), Ok(1));
        assert_eq!(validate_limit(50), Ok(50));
        assert_eq!(validate_limit(51), Err(SearchError::InvalidLimit));
        assert_eq!(validate_limit(u32::MAX), Err(SearchError::InvalidLimit));
    }

    #[test]
    fn cursor_round_trips_and_rejects_malformed() {
        assert_eq!(decode_cursor(""), Ok(0));
        for offset in [0usize, 1, 25, 1000, 1_000_000] {
            let encoded = encode_cursor(offset);
            assert_eq!(decode_cursor(&encoded), Ok(offset), "{encoded}");
        }
        assert_eq!(base64url_encode(b"o:0"), "bzow");
        for bad in [
            "not-base64!",
            "eDox",
            "bzot",
            "bzow=",
            "bzo",
            "bzow!",
            "o:1",
        ] {
            assert_eq!(
                decode_cursor(bad),
                Err(SearchError::InvalidCursor),
                "expected invalid cursor for {bad:?}"
            );
        }
        assert_eq!(
            decode_cursor(&"A".repeat(MAX_CURSOR_LEN + 1)),
            Err(SearchError::InvalidCursor)
        );
        // "o:-1" is invalid
        assert_eq!(
            decode_cursor(&base64url_encode(b"o:-1")),
            Err(SearchError::InvalidCursor)
        );
    }

    #[test]
    fn proto_request_maps_contract_fields() {
        let request = SearchRequest {
            query: "  design tokens  ".into(),
            filter: SearchFilter {
                workspace_id: Some(" ws-1 ".into()),
                room_id: Some("ignored-in-proto".into()),
                ..SearchFilter::default()
            },
            limit: 0,
            cursor: encode_cursor(50),
            ..SearchRequest::default()
        };
        let proto = to_proto_request(&request).unwrap();
        assert_eq!(proto.query, "design tokens");
        assert_eq!(proto.workspace_id, "ws-1");
        assert_eq!(proto.limit, 25);
        assert_eq!(proto.cursor, encode_cursor(50));

        let bad = SearchRequest {
            query: "   ".into(),
            ..SearchRequest::default()
        };
        assert_eq!(to_proto_request(&bad), Err(SearchError::EmptyQuery));

        let bad_limit = SearchRequest {
            query: "ok".into(),
            limit: 51,
            ..SearchRequest::default()
        };
        assert_eq!(to_proto_request(&bad_limit), Err(SearchError::InvalidLimit));
    }

    #[test]
    fn parses_keywords_and_quoted_phrases_keeping_cjk() {
        let parsed = parse_query("\"design tokens\" 東京カフェ launch");
        assert_eq!(
            parsed.terms,
            vec!["design", "tokens", "東京カフェ", "launch"]
        );
        assert_eq!(
            parsed.clauses,
            vec![
                QueryClause::Phrase("design tokens".into()),
                QueryClause::Keyword("東京カフェ".into()),
                QueryClause::Keyword("launch".into()),
            ]
        );
        assert_eq!(parsed.phrases, vec!["design tokens"]);
        assert!(parsed.accepts(SearchMode::All, 3));
        assert!(!parsed.accepts(SearchMode::All, 2));
        assert!(parsed.accepts(SearchMode::Any, 1));
        assert!(!parsed.accepts(SearchMode::Any, 0));
    }
}
