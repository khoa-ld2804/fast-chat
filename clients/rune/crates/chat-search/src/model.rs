//! Shared search domain models: scopes, filters, hits, and ranked results.
//!
//! Native search mirrors the web product's global search surface
//! (`clients/web/src/core/search`): scoped slices, a token/term ranking model
//! for the locally loaded corpus, and backend BM25 message hits converted
//! into one result shape.

use std::collections::HashMap;

use chat_core::proto;

/// Maximum query length in Unicode scalar values (docs/10 §3.12).
pub const MAX_QUERY_RUNES: usize = 256;
/// Default page size when the request asks for 0/unspecified (docs/10 §3.12).
pub const DEFAULT_LIMIT: u32 = 25;
/// Maximum page size; values above are rejected, never clamped.
pub const MAX_LIMIT: u32 = 50;
/// Default plain-text snippet window around the first match, in runes.
pub const SNIPPET_RUNES: usize = 220;
/// Local snippet window used by the web client (shorter than backend hits).
pub const LOCAL_SNIPPET_RUNES: usize = 150;

/// Search slices exposed as tabs/chips in the global search surface.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub enum GlobalSearchScope {
    #[default]
    All,
    Messages,
    Files,
    People,
    Rooms,
}

impl GlobalSearchScope {
    pub const ALL: [GlobalSearchScope; 5] = [
        GlobalSearchScope::All,
        GlobalSearchScope::Messages,
        GlobalSearchScope::Files,
        GlobalSearchScope::People,
        GlobalSearchScope::Rooms,
    ];

    pub const fn id(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Messages => "messages",
            Self::Files => "files",
            Self::People => "people",
            Self::Rooms => "rooms",
        }
    }

    pub const fn label(self) -> &'static str {
        match self {
            Self::All => "Everything",
            Self::Messages => "Messages",
            Self::Files => "Files",
            Self::People => "People",
            Self::Rooms => "Rooms",
        }
    }

    pub const fn short_label(self) -> &'static str {
        match self {
            Self::All => "All",
            Self::Messages => "Msgs",
            Self::Files => "Files",
            Self::People => "People",
            Self::Rooms => "Rooms",
        }
    }

    pub const fn hint(self) -> &'static str {
        match self {
            Self::All => "Everything in the workspace",
            Self::Messages => "Messages, forum posts and comments",
            Self::Files => "Attachments and documents",
            Self::People => "Members and their profiles",
            Self::Rooms => "Channels, DMs, forums and docs",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "all" => Some(Self::All),
            "messages" => Some(Self::Messages),
            "files" => Some(Self::Files),
            "people" => Some(Self::People),
            "rooms" => Some(Self::Rooms),
            _ => None,
        }
    }

    pub const fn includes(self, kind: SearchKind) -> bool {
        match self {
            Self::All => true,
            Self::Messages => matches!(
                kind,
                SearchKind::Message | SearchKind::ForumPost | SearchKind::ForumComment
            ),
            Self::Files => matches!(kind, SearchKind::File | SearchKind::Document),
            Self::People => matches!(kind, SearchKind::Person),
            Self::Rooms => matches!(kind, SearchKind::Room),
        }
    }
}

/// Searchable result categories across the workspace.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub enum SearchKind {
    #[default]
    Message,
    ForumPost,
    ForumComment,
    Document,
    File,
    Person,
    Room,
}

impl SearchKind {
    pub const fn id(self) -> &'static str {
        match self {
            Self::Message => "message",
            Self::ForumPost => "forum-post",
            Self::ForumComment => "forum-comment",
            Self::Document => "document",
            Self::File => "file",
            Self::Person => "person",
            Self::Room => "room",
        }
    }

    pub fn from_id(id: &str) -> Option<Self> {
        match id {
            "message" => Some(Self::Message),
            "forum-post" => Some(Self::ForumPost),
            "forum-comment" => Some(Self::ForumComment),
            "document" => Some(Self::Document),
            "file" => Some(Self::File),
            "person" => Some(Self::Person),
            "room" => Some(Self::Room),
            _ => None,
        }
    }
}

/// Per-scope hit counts computed from the unscoped result list.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct ScopeCounts {
    pub all: usize,
    pub messages: usize,
    pub files: usize,
    pub people: usize,
    pub rooms: usize,
}

impl ScopeCounts {
    pub fn from_results(results: &[SearchResult]) -> Self {
        let mut counts = Self::default();
        for result in results {
            counts.all += 1;
            for scope in GlobalSearchScope::ALL {
                if scope == GlobalSearchScope::All || !scope.includes(result.kind) {
                    continue;
                }
                match scope {
                    GlobalSearchScope::Messages => counts.messages += 1,
                    GlobalSearchScope::Files => counts.files += 1,
                    GlobalSearchScope::People => counts.people += 1,
                    GlobalSearchScope::Rooms => counts.rooms += 1,
                    GlobalSearchScope::All => {}
                }
            }
        }
        counts
    }

    pub fn get(&self, scope: GlobalSearchScope) -> usize {
        match scope {
            GlobalSearchScope::All => self.all,
            GlobalSearchScope::Messages => self.messages,
            GlobalSearchScope::Files => self.files,
            GlobalSearchScope::People => self.people,
            GlobalSearchScope::Rooms => self.rooms,
        }
    }
}

/// Query matching strictness for local ranking.
///
/// `All` requires every query term (backend BM25 default); `Any` accepts a
/// subset (used for partial local matches and legacy fallback).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum SearchMode {
    #[default]
    All,
    Any,
}

impl SearchMode {
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::All => "all",
            Self::Any => "any",
        }
    }
}

/// Optional filters that are not expressible in `SearchMessagesRequest`.
///
/// The RPC contract only has `workspace_id`; room/author/date/attachment
/// filters are applied client-side to returned message hits and to the local
/// corpus. Workspace filtering happens on the server (and local docs carry
/// `workspace_id` for the local path).
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct SearchFilter {
    /// Restrict to one room id.
    pub room_id: Option<String>,
    /// Restrict to one sender/user id.
    pub author_id: Option<String>,
    /// Inclusive lower bound on `created_at` (unix milliseconds).
    pub after_ms: Option<i64>,
    /// Inclusive upper bound on `created_at` (unix milliseconds).
    pub before_ms: Option<i64>,
    /// Require at least one attachment (on messages/files).
    pub has_attachment: bool,
    /// Restrict to docs in this workspace (also sent to `SearchMessagesRequest`).
    pub workspace_id: Option<String>,
}

impl SearchFilter {
    pub fn is_active(&self, ignore_workspace: bool) -> bool {
        self.room_id.is_some()
            || self.author_id.is_some()
            || self.after_ms.is_some()
            || self.before_ms.is_some()
            || self.has_attachment
            || (!ignore_workspace && self.workspace_id.is_some())
    }

    /// Value-based check shared by local docs and mapped backend hits.
    pub fn matches_values(
        &self,
        room_id: &str,
        author_id: &str,
        created_at_ms: Option<i64>,
        has_attachment: bool,
        workspace_id: Option<&str>,
    ) -> bool {
        if let Some(room) = self.room_id.as_deref()
            && !room.is_empty()
            && room_id != room
        {
            return false;
        }
        if let Some(author) = self.author_id.as_deref()
            && !author.is_empty()
            && author_id != author
        {
            return false;
        }
        if self.has_attachment && !has_attachment {
            return false;
        }
        if let Some(after) = self.after_ms {
            match created_at_ms {
                Some(ts) if ts >= after => {}
                _ => return false,
            }
        }
        if let Some(before) = self.before_ms {
            match created_at_ms {
                Some(ts) if ts <= before => {}
                _ => return false,
            }
        }
        if let Some(ws) = self.workspace_id.as_deref()
            && !ws.is_empty()
            && workspace_id.is_some_and(|value| value != ws)
        {
            return false;
        }
        true
    }

    pub fn matches_message(&self, message: &proto::Message) -> bool {
        self.matches_values(
            &message.room_id,
            &message.sender_id,
            timestamp_ms(message.created_at.as_ref()),
            !message.attachments.is_empty(),
            None,
        )
    }
}

/// A local searchable document before indexing.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct SearchDocument {
    pub id: String,
    pub kind: SearchKind,
    pub title: String,
    pub body: String,
    pub snippet: Option<String>,
    pub meta: Option<String>,
    pub keyword: Option<String>,
    pub tags: Vec<String>,
    pub room_id: Option<String>,
    pub room_label: Option<String>,
    pub workspace_id: Option<String>,
    pub author_id: Option<String>,
    pub author_name: Option<String>,
    pub created_at_ms: Option<i64>,
    pub has_attachment: bool,
    pub text: Option<String>,
    /// Original message id when this doc represents a chat message.
    pub message_id: Option<String>,
    pub file_kind: Option<String>,
    pub room_kind: Option<String>,
}

impl SearchDocument {
    /// Convenience constructor for chat message documents in tests/local builders.
    pub fn message(
        id: impl Into<String>,
        room_id: impl Into<String>,
        room_label: impl Into<String>,
        author_id: impl Into<String>,
        author_name: impl Into<String>,
        body: impl Into<String>,
        created_at_ms: i64,
        has_attachment: bool,
    ) -> Self {
        let id = id.into();
        let room_id = room_id.into();
        let room_label = room_label.into();
        let author_id = author_id.into();
        let author_name = author_name.into();
        let body = body.into();
        let message_id = id.strip_prefix("message:").unwrap_or(&id).to_owned();
        Self {
            id,
            kind: SearchKind::Message,
            title: author_name.clone(),
            body: body.clone(),
            meta: Some(room_label.clone()),
            room_id: Some(room_id),
            room_label: Some(room_label),
            author_id: Some(author_id),
            author_name: Some(author_name),
            created_at_ms: Some(created_at_ms),
            has_attachment,
            text: Some(body),
            message_id: Some(message_id),
            ..Self::default()
        }
    }
}

/// Unified ranked result row for the search UI.
#[derive(Debug, Clone, PartialEq)]
pub struct SearchResult {
    pub id: String,
    pub kind: SearchKind,
    pub title: String,
    pub snippet: String,
    pub meta: String,
    pub score: f64,
    /// Folded query terms used for highlighting.
    pub terms: Vec<String>,
    pub room_id: String,
    pub room_label: String,
    pub author_id: String,
    pub author_name: Option<String>,
    pub text: String,
    /// Relative/localized time label computed at mapping time.
    pub time: String,
    pub created_at_ms: Option<i64>,
    pub message_id: Option<String>,
    pub file_kind: Option<String>,
    pub room_kind: Option<String>,
    pub tags: Vec<String>,
}

impl SearchResult {
    pub fn is_message(&self) -> bool {
        self.kind == SearchKind::Message
    }
}

/// Where a selected result jumps in the native shell.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JumpTarget {
    pub room_id: String,
    pub message_id: Option<String>,
    pub result_id: String,
}

/// Backend `MessageSearchHit` converted into the domain hit shape.
#[derive(Debug, Clone, PartialEq)]
pub struct SearchHit {
    pub message: proto::Message,
    pub score: f64,
    pub room_name: String,
    pub snippet: String,
}

impl SearchHit {
    pub fn from_proto(hit: proto::MessageSearchHit) -> Option<Self> {
        let message = hit.message?;
        if message.id.is_empty() {
            return None;
        }
        Some(Self {
            message,
            score: hit.score,
            room_name: hit.room_name,
            snippet: hit.snippet,
        })
    }

    pub fn created_at_ms(&self) -> Option<i64> {
        timestamp_ms(self.message.created_at.as_ref())
    }
}

/// One page of backend message hits.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct SearchPage {
    pub hits: Vec<SearchHit>,
    pub next_cursor: String,
    pub took_ms: u32,
}

/// Convert a protobuf timestamp to unix milliseconds.
pub fn timestamp_ms(ts: Option<&prost_types::Timestamp>) -> Option<i64> {
    ts.map(|ts| ts.seconds.saturating_mul(1000) + i64::from(ts.nanos / 1_000_000))
}

/// Look up a message in a specific locally loaded room.
pub fn find_local_message<'a>(
    store: &'a chat_core::store::ChatStore,
    room_id: &str,
    message_id: &str,
) -> Option<&'a proto::Message> {
    store.message(room_id, message_id)
}

/// Look up a message by id across every loaded room (for hits whose room is
/// unknown or for jump context).
pub fn find_loaded_message<'a>(
    store: &'a chat_core::store::ChatStore,
    message_id: &str,
) -> Option<&'a proto::Message> {
    for room in store.rooms() {
        if let Some(message) = store.message(&room.id, message_id) {
            return Some(message);
        }
    }
    None
}

/// Resolve display names for user ids (fallback: id itself).
pub fn author_name_map(users: &[proto::User]) -> HashMap<String, String> {
    users
        .iter()
        .map(|user| {
            let name = if !user.display_name.trim().is_empty() {
                user.display_name.trim().to_owned()
            } else if !user.handle.trim().is_empty() {
                user.handle.trim().to_owned()
            } else {
                user.id.clone()
            };
            (user.id.clone(), name)
        })
        .collect()
}
