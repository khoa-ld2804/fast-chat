//! Paginated forum comment-tree loading + connector layout metadata.
//!
//! Web reference: `data/forum/comment-loader.ts` (BFS/DFS pagination per
//! parent, limit 100, cursor guard, expand only while `reply_count > 0 && depth
//! < 8`) and `CommentNode.tsx` (visual depth cap + collapse/continue-thread).

use std::collections::{BTreeMap, BTreeSet};

use crate::error::{DomainError, DomainResult};
use crate::forum::state::ForumState;
use crate::forum::types::*;

#[derive(Debug, Clone, PartialEq)]
pub struct CommentPageRequest {
    pub post_id: String,
    /// `None` = roots; `Some(id)` = direct replies.
    pub parent_id: Option<String>,
    pub cursor: Option<String>,
    pub limit: u32,
}

#[derive(Debug, Clone, PartialEq)]
pub struct CommentPage {
    pub comments: Vec<ForumComment>,
    pub next_cursor: Option<String>,
}

/// Callback used by [`load_comment_thread`] to fetch one page.
pub type CommentPageFetcher<'a> = dyn FnMut(&CommentPageRequest) -> DomainResult<CommentPage> + 'a;

/// Builds a complete post comment tree by paginating every expanded parent.
///
/// Callers drive this with async RPCs: repeatedly call [`Self::next_request`],
/// fetch the page, hand it to [`Self::apply_page`]. The traversal follows the
/// web loader: roots first, then each parent with `reply_count > 0` and
/// `depth < 8`; repeated cursors terminate the loop defensively.
#[derive(Debug, Clone)]
pub struct CommentTreeBuilder {
    post_id: String,
    thread: ForumCommentThread,
    queue: Vec<CommentPageRequest>,
    seen_cursors: BTreeMap<String, BTreeSet<String>>,
    expanded: BTreeSet<String>,
    max_pages: usize,
    pages_fetched: usize,
}

impl CommentTreeBuilder {
    pub fn new(post_id: impl Into<String>) -> Self {
        let post_id = post_id.into();
        let mut builder = Self {
            post_id: post_id.clone(),
            thread: ForumCommentThread::empty(),
            queue: Vec::new(),
            seen_cursors: BTreeMap::new(),
            expanded: BTreeSet::new(),
            max_pages: 512,
            pages_fetched: 0,
        };
        builder.enqueue(parent_request(&post_id, None, None));
        builder
    }

    pub fn with_max_pages(mut self, max_pages: usize) -> Self {
        self.max_pages = max_pages.max(1);
        self
    }

    fn parent_key(parent_id: Option<&str>) -> String {
        parent_id.unwrap_or("").to_owned()
    }

    fn enqueue(&mut self, request: CommentPageRequest) {
        self.queue.push(request);
    }

    /// Next page to fetch, or `None` when the tree is complete.
    pub fn next_request(&mut self) -> Option<CommentPageRequest> {
        if self.pages_fetched >= self.max_pages {
            return None;
        }
        self.queue.first().cloned()
    }

    /// Applies a fetched page; returns number of newly added comments.
    pub fn apply_page(&mut self, page: CommentPage) -> DomainResult<usize> {
        if self.queue.is_empty() {
            return Err(DomainError::failed_precondition("unexpected_comment_page"));
        }
        let request = self.queue.remove(0);
        self.pages_fetched += 1;
        let parent_key = Self::parent_key(request.parent_id.as_deref());
        // Validate wire parents before mutating anything; never re-parent.
        for comment in &page.comments {
            if !comment.post_id.is_empty() && comment.post_id != self.post_id {
                continue;
            }
            if let Some(wire_parent) = comment
                .parent_id
                .as_deref()
                .filter(|parent| !parent.is_empty())
            {
                if Some(wire_parent) != request.parent_id.as_deref() {
                    return Err(DomainError::invalid("parent_mismatch").with_field("parent_id"));
                }
            }
        }
        if let Some(cursor) = &request.cursor {
            if !self
                .seen_cursors
                .entry(parent_key.clone())
                .or_default()
                .insert(cursor.clone())
            {
                // Repeated cursor: stop this branch instead of looping.
                return Ok(0);
            }
        }
        let mut added = 0usize;
        let mut enqueue_replies: Vec<(String, u32, u32)> = Vec::new();
        for mut comment in page.comments {
            let comment_parent = comment
                .parent_id
                .clone()
                .filter(|parent| !parent.is_empty())
                .or_else(|| request.parent_id.clone());
            if comment.post_id.is_empty() {
                comment.post_id = self.post_id.clone();
            }
            if comment.post_id != self.post_id {
                continue;
            }
            comment.parent_id = comment_parent;
            let id = comment.id.clone();
            let is_new = !self.thread.by_id.contains_key(&id);
            if is_new {
                match comment.parent_id.as_deref() {
                    Some(parent) => {
                        let siblings = self
                            .thread
                            .children_by_parent_id
                            .entry(parent.to_owned())
                            .or_default();
                        if !siblings.contains(&id) {
                            siblings.push(id.clone());
                        }
                    }
                    None => {
                        if !self.thread.root_ids.contains(&id) {
                            self.thread.root_ids.push(id.clone());
                        }
                    }
                }
                added += 1;
            }
            if let Some(parent) = &comment.parent_id {
                if !self.thread.by_id.contains_key(parent) {
                    // Orphan reply (parent not returned in this page); still index it.
                    self.thread
                        .children_by_parent_id
                        .entry(parent.clone())
                        .or_default();
                }
            }
            if comment.reply_count > 0
                && comment.depth < FORUM_MAX_DEPTH
                && self.expanded.insert(id.clone())
            {
                // Tombstoned comments keep their replies; continue expanding
                // them by depth/cursor rules.
                enqueue_replies.push((id.clone(), comment.depth, comment.reply_count));
            }
            self.thread.by_id.insert(id, comment);
        }
        match page.next_cursor.filter(|c| !c.is_empty()) {
            Some(next) if next != request.cursor.clone().unwrap_or_default() => {
                self.enqueue(parent_request(
                    &self.post_id,
                    request.parent_id.clone(),
                    Some(next),
                ));
            }
            _ => {
                // Page complete for this parent; enqueue direct replies in
                // ascending order (already ordered by server room_seq).
                let _ = enqueue_replies;
            }
        }
        // Enqueue children of comments that are now fully listed. Re-scan in
        // insertion order for deterministic traversal.
        if !self
            .queue
            .iter()
            .any(|req| req.parent_id == request.parent_id)
        {
            let parents: Vec<String> = if request.parent_id.is_none() {
                self.thread.root_ids.clone()
            } else {
                self.thread
                    .children_by_parent_id
                    .get(request.parent_id.as_deref().unwrap_or(""))
                    .cloned()
                    .unwrap_or_default()
            };
            for parent in parents {
                if !self.expanded.contains(&parent) {
                    continue;
                }
                let already = self
                    .queue
                    .iter()
                    .any(|req| req.parent_id.as_deref() == Some(parent.as_str()));
                if !already {
                    self.enqueue(parent_request(&self.post_id, Some(parent), None));
                }
            }
        }
        Ok(added)
    }

    pub fn thread(&self) -> &ForumCommentThread {
        &self.thread
    }

    pub fn finish(self) -> ForumCommentThread {
        self.thread
    }
}

fn parent_request(
    post_id: &str,
    parent_id: Option<String>,
    cursor: Option<String>,
) -> CommentPageRequest {
    CommentPageRequest {
        post_id: post_id.to_owned(),
        parent_id,
        cursor,
        limit: FORUM_COMMENT_PAGE_LIMIT,
    }
}

/// Synchronous helper used by tests/controllers with a page fetcher.
pub fn load_comment_thread(
    post_id: &str,
    fetch: &mut CommentPageFetcher<'_>,
) -> DomainResult<ForumCommentThread> {
    let mut builder = CommentTreeBuilder::new(post_id);
    while let Some(request) = builder.next_request() {
        let page = fetch(&request)?;
        builder.apply_page(page)?;
    }
    Ok(builder.finish())
}

/// Lazily cached comment loader (one per API client) with generation-based
/// invalidation so stale in-flight results never commit after `invalidate`.
#[derive(Debug, Default)]
pub struct ForumCommentLoader {
    cache: BTreeMap<String, ForumCommentThread>,
    generation: u64,
}

impl ForumCommentLoader {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn generation(&self) -> u64 {
        self.generation
    }

    pub fn cached(&self, post_id: &str) -> Option<&ForumCommentThread> {
        self.cache.get(post_id)
    }

    /// Bumps the generation; a specific post drops only that cache entry.
    pub fn invalidate(&mut self, post_id: Option<&str>) {
        self.generation = self.generation.wrapping_add(1);
        match post_id {
            Some(post_id) => {
                self.cache.remove(post_id);
            }
            None => self.cache.clear(),
        }
    }

    /// Fetches the full tree for `post_id` and commits it only if the loader
    /// generation did not change during the fetch.
    pub fn load(
        &mut self,
        post_id: &str,
        fetch: &mut CommentPageFetcher<'_>,
    ) -> DomainResult<Option<ForumCommentThread>> {
        let observed = self.generation;
        let thread = load_comment_thread(post_id, fetch)?;
        if self.generation != observed {
            return Ok(None);
        }
        self.cache.insert(post_id.to_owned(), thread.clone());
        Ok(Some(thread))
    }

    /// Inserts an already-built tree (used after async RPC + generation check).
    pub fn commit(&mut self, post_id: &str, thread: ForumCommentThread, observed: u64) -> bool {
        if self.generation != observed {
            return false;
        }
        self.cache.insert(post_id.to_owned(), thread);
        true
    }
}

/// Connector layout metadata for one visible comment node. UI derives curved
/// elbow edges from these fields; no geometry is hard-coded in the domain.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ThreadConnector {
    pub comment_id: String,
    pub parent_id: Option<String>,
    pub depth: u32,
    /// Indent levels (0–3). Depth 4+ stops indenting.
    pub indent_levels: u32,
    /// True when the node is below the visual cap (depth > 3): render flat
    /// with a "Continue thread" affordance if it has children.
    pub flat: bool,
    pub collapsed: bool,
    /// Direct children visible as branches (empty when collapsed).
    pub visible_child_ids: Vec<String>,
    /// Non-deleted descendants hidden by collapse (direct + nested).
    pub hidden_reply_count: u32,
    /// Direct non-deleted child comments.
    pub direct_reply_count: u32,
    pub has_continue_thread: bool,
    /// One independent connector lane per visible direct reply.
    pub connector_lanes: u32,
}

/// Computes pre-order connector metadata for a post's visible comment tree.
pub fn thread_connectors(state: &ForumState, post_id: &str) -> Vec<ThreadConnector> {
    let Some(thread) = state.comments_by_post.get(post_id) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    let roots = thread.root_ids.clone();
    for root in roots {
        push_connector(state, thread, &root, &mut out);
    }
    out
}

fn push_connector(
    state: &ForumState,
    thread: &ForumCommentThread,
    id: &str,
    out: &mut Vec<ThreadConnector>,
) {
    let Some(comment) = thread.by_id.get(id) else {
        return;
    };
    let child_ids = thread
        .children_by_parent_id
        .get(id)
        .cloned()
        .unwrap_or_default();
    let direct_reply_count = child_ids
        .iter()
        .filter(|child| {
            thread
                .by_id
                .get(*child)
                .map(|c| !c.is_deleted())
                .unwrap_or(false)
        })
        .count() as u32;
    let collapsed = state.collapsed_ids.contains(id);
    let visible_child_ids: Vec<String> = if collapsed {
        Vec::new()
    } else {
        child_ids
            .iter()
            .filter(|child| thread.by_id.contains_key(*child))
            .cloned()
            .collect()
    };
    let hidden_reply_count = if collapsed {
        count_descendants_non_deleted(thread, id).min(u32::MAX as usize) as u32
    } else {
        0
    };
    let depth = comment.depth.max(1);
    let flat = depth >= FORUM_MAX_VISUAL_DEPTH;
    out.push(ThreadConnector {
        comment_id: id.to_owned(),
        parent_id: comment.parent_id.clone(),
        depth,
        indent_levels: (depth - 1).min(FORUM_MAX_VISUAL_DEPTH - 1),
        flat,
        collapsed,
        connector_lanes: visible_child_ids.len() as u32,
        visible_child_ids: visible_child_ids.clone(),
        hidden_reply_count,
        direct_reply_count,
        has_continue_thread: flat && !visible_child_ids.is_empty(),
    });
    for child in visible_child_ids {
        push_connector(state, thread, &child, out);
    }
}

fn count_descendants_non_deleted(thread: &ForumCommentThread, id: &str) -> usize {
    let mut total = 0usize;
    let Some(children) = thread.children_by_parent_id.get(id) else {
        return 0;
    };
    for child in children {
        if let Some(comment) = thread.by_id.get(child) {
            if !comment.is_deleted() {
                total += 1;
            }
            total += count_descendants_non_deleted(thread, child);
        }
    }
    total
}
