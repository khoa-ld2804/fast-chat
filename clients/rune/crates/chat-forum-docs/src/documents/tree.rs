//! Client-side document room tree / sidebar ordering.
//!
//! The proto has no folder/move/delete-room RPC (only `RoomService.CreateRoom`,
//! `ListRooms`, `DocumentService.GetDocument/UpdateDocument`), so folder
//! hierarchy, ordering and collapse state are local layout metadata. Document
//! nodes are keyed by their room id; mutations that would affect persisted
//! content (rename/save) still go through `UpdateDocument`.

use std::collections::{BTreeMap, BTreeSet};

use crate::error::{DomainError, DomainResult};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DocumentNodeKind {
    Folder,
    Document,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct DocumentTreeNode {
    pub id: String,
    pub kind: DocumentNodeKind,
    pub title: String,
    pub parent_id: Option<String>,
    /// Position within the sibling list (maintained by `move_node`).
    pub order: u32,
    /// True when this node mirrors a server room (vs local-only folder).
    pub server_room: bool,
}

impl DocumentTreeNode {
    pub fn is_folder(&self) -> bool {
        self.kind == DocumentNodeKind::Folder
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SidebarRow {
    pub id: String,
    pub kind: DocumentNodeKind,
    pub title: String,
    pub depth: u32,
    pub parent_id: Option<String>,
    pub has_children: bool,
    pub collapsed: bool,
}

/// Ordered forest of folders + document rooms with sidebar projection.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct DocumentTree {
    nodes: BTreeMap<String, DocumentTreeNode>,
    /// Root node ids in sidebar order.
    roots: Vec<String>,
    /// Children by parent id, in sidebar order.
    children: BTreeMap<String, Vec<String>>,
    collapsed: BTreeSet<String>,
    /// Locally selected sidebar document room (open via controller).
    pub selected_id: Option<String>,
    next_folder_seq: u64,
}

impl DocumentTree {
    pub fn new() -> Self {
        Self::default()
    }

    /// Builds a tree from RoomService document rooms (server order preserved).
    pub fn from_rooms(rooms: &[chat_proto::v1::Room]) -> Self {
        let mut tree = Self::new();
        for room in rooms
            .iter()
            .filter(|room| room.kind == chat_proto::v1::RoomKind::Document as i32)
        {
            tree.insert_document(room.id.clone(), room.name.clone());
        }
        tree
    }

    /// Syncs document rooms from a server list: existing nodes keep their
    /// local folder/order placement, new rooms are appended at root, removed
    /// server rooms are pruned (and their placeholders dropped).
    pub fn sync_rooms(&mut self, rooms: &[chat_proto::v1::Room]) {
        let incoming: BTreeSet<&str> = rooms
            .iter()
            .filter(|room| room.id != "" && room.kind == chat_proto::v1::RoomKind::Document as i32)
            .map(|room| room.id.as_str())
            .collect();
        let stale: Vec<String> = self
            .nodes
            .values()
            .filter(|node| node.kind == DocumentNodeKind::Document && node.server_room)
            .filter(|node| !incoming.contains(node.id.as_str()))
            .map(|node| node.id.clone())
            .collect();
        for id in stale {
            self.remove_node_raw(&id);
        }
        for room in rooms {
            if room.id.is_empty() || room.kind != chat_proto::v1::RoomKind::Document as i32 {
                continue;
            }
            if self.nodes.contains_key(&room.id) {
                if let Some(node) = self.nodes.get_mut(&room.id) {
                    node.title = room.name.clone();
                }
            } else {
                self.insert_document(room.id.clone(), room.name.clone());
            }
        }
    }

    fn insert_document(&mut self, room_id: String, title: String) {
        if self.nodes.contains_key(&room_id) {
            return;
        }
        let order = self.roots.len() as u32;
        self.nodes.insert(
            room_id.clone(),
            DocumentTreeNode {
                id: room_id.clone(),
                kind: DocumentNodeKind::Document,
                title,
                parent_id: None,
                order,
                server_room: true,
            },
        );
        self.roots.push(room_id);
    }

    pub fn select(&mut self, id: impl Into<String>) {
        self.selected_id = Some(id.into());
    }

    pub fn node(&self, id: &str) -> Option<&DocumentTreeNode> {
        self.nodes.get(id)
    }

    pub fn nodes(&self) -> impl Iterator<Item = &DocumentTreeNode> {
        self.nodes.values()
    }

    pub fn root_ids(&self) -> &[String] {
        &self.roots
    }

    pub fn child_ids(&self, parent_id: &str) -> &[String] {
        self.children
            .get(parent_id)
            .map(Vec::as_slice)
            .unwrap_or(&[])
    }

    pub fn children_of(&self, parent_id: Option<&str>) -> &[String] {
        match parent_id {
            Some(parent) => self.child_ids(parent),
            None => &self.roots,
        }
    }

    /// Adds a local folder at root (or under a folder parent).
    pub fn create_folder(&mut self, title: impl Into<String>) -> DomainResult<String> {
        self.next_folder_seq = self.next_folder_seq.wrapping_add(1);
        let id = format!("folder:{}", self.next_folder_seq);
        let title = title.into();
        self.nodes.insert(
            id.clone(),
            DocumentTreeNode {
                id: id.clone(),
                kind: DocumentNodeKind::Folder,
                title,
                parent_id: None,
                order: self.roots.len() as u32,
                server_room: false,
            },
        );
        self.roots.push(id.clone());
        Ok(id)
    }

    pub fn create_folder_in(
        &mut self,
        parent_id: Option<&str>,
        title: impl Into<String>,
    ) -> DomainResult<String> {
        if let Some(parent) = parent_id {
            let Some(parent_node) = self.nodes.get(parent) else {
                return Err(DomainError::not_found("document_not_found").with_field("parent_id"));
            };
            if parent_node.kind != DocumentNodeKind::Folder {
                return Err(DomainError::invalid("invalid_move").with_field("parent_id"));
            }
        }
        let id = self.create_folder(title)?;
        let index = self.children_of(parent_id).len();
        self.move_node(&id, parent_id, index)?;
        Ok(id)
    }

    pub fn rename_node(&mut self, id: &str, title: impl Into<String>) -> DomainResult<()> {
        let node = self
            .nodes
            .get_mut(id)
            .ok_or_else(|| DomainError::not_found("document_not_found").with_field("node_id"))?;
        node.title = title.into();
        Ok(())
    }

    /// Moves a folder or document under `new_parent` (None = root) at `index`.
    /// Rejects self/descendant moves (cycle prevention), document parents and
    /// unknown ids.
    pub fn move_node(
        &mut self,
        id: &str,
        new_parent: Option<&str>,
        index: usize,
    ) -> DomainResult<()> {
        let Some(node) = self.nodes.get(id).cloned() else {
            return Err(DomainError::not_found("document_not_found").with_field("node_id"));
        };
        if let Some(parent_id) = new_parent {
            let Some(parent) = self.nodes.get(parent_id) else {
                return Err(DomainError::not_found("document_not_found").with_field("parent_id"));
            };
            if parent.kind != DocumentNodeKind::Folder {
                return Err(DomainError::invalid("invalid_move").with_field("parent_id"));
            }
            if parent_id == id || self.is_descendant(parent_id, id) {
                return Err(DomainError::invalid("move_cycle").with_field("parent_id"));
            }
        }
        // Detach from current sibling list.
        match &node.parent_id {
            Some(old_parent) => {
                if let Some(list) = self.children.get_mut(old_parent) {
                    list.retain(|entry| entry != id);
                }
            }
            None => self.roots.retain(|entry| entry != id),
        }
        // Attach at clamped index.
        let target_list = match new_parent {
            Some(parent) => self.children.entry(parent.to_owned()).or_default(),
            None => &mut self.roots,
        };
        let clamped = index.min(target_list.len());
        target_list.insert(clamped, id.to_owned());
        if let Some(node) = self.nodes.get_mut(id) {
            node.parent_id = new_parent.map(str::to_owned);
        }
        self.reindex_siblings(new_parent);
        Ok(())
    }

    pub fn toggle_collapsed(&mut self, id: &str) {
        if !self.collapsed.remove(id) {
            if self
                .nodes
                .get(id)
                .map(|node| node.kind == DocumentNodeKind::Folder && !self.child_ids(id).is_empty())
                .unwrap_or(false)
            {
                self.collapsed.insert(id.to_owned());
            }
        }
    }

    pub fn is_collapsed(&self, id: &str) -> bool {
        self.collapsed.contains(id)
    }

    pub fn set_collapsed(&mut self, id: &str, collapsed: bool) -> bool {
        if collapsed {
            if !self.nodes.contains_key(id) {
                return false;
            }
            self.collapsed.insert(id.to_owned())
        } else {
            self.collapsed.remove(id)
        }
    }

    /// Removes a node from the local tree. Removing a folder removes its
    /// subtree; document room deletion is local-only (no proto DeleteRoom).
    pub fn remove_node(&mut self, id: &str) -> bool {
        if !self.nodes.contains_key(id) {
            return false;
        }
        self.remove_node_raw(id);
        true
    }

    fn remove_node_raw(&mut self, id: &str) {
        let Some(node) = self.nodes.remove(id) else {
            return;
        };
        self.collapsed.remove(id);
        let children = self.children.remove(id).unwrap_or_default();
        for child in children {
            self.remove_node_raw(&child);
        }
        match node.parent_id {
            Some(parent) => {
                if let Some(list) = self.children.get_mut(&parent) {
                    list.retain(|entry| entry != id);
                }
                let parent_clone = Some(parent);
                self.reindex_siblings(parent_clone.as_deref());
            }
            None => {
                self.roots.retain(|entry| entry != id);
                self.reindex_siblings(None);
            }
        }
    }

    fn is_descendant(&self, candidate: &str, ancestor: &str) -> bool {
        let mut current = self
            .nodes
            .get(candidate)
            .and_then(|node| node.parent_id.clone());
        while let Some(parent) = current {
            if parent == ancestor {
                return true;
            }
            current = self
                .nodes
                .get(&parent)
                .and_then(|node| node.parent_id.clone());
        }
        false
    }

    fn reindex_siblings(&mut self, parent: Option<&str>) {
        let ids: Vec<String> = match parent {
            Some(parent) => self.children.get(parent).cloned().unwrap_or_default(),
            None => self.roots.clone(),
        };
        for (index, id) in ids.into_iter().enumerate() {
            if let Some(node) = self.nodes.get_mut(&id) {
                node.order = index as u32;
            }
        }
    }

    /// Flattens the visible sidebar in pre-order respecting collapsed folders.
    pub fn sidebar_rows(&self) -> Vec<SidebarRow> {
        let mut rows = Vec::new();
        self.push_rows(None, 0, &mut rows);
        rows
    }

    /// Number of visible sidebar rows without materializing the clone vector.
    pub fn sidebar_row_count(&self) -> usize {
        fn count(tree: &DocumentTree, parent: Option<&str>) -> usize {
            let mut total = 0;
            for id in tree.children_of(parent) {
                if !tree.nodes.contains_key(id) {
                    continue;
                }
                total += 1;
                let collapsed = tree.collapsed.contains(id);
                if !tree.child_ids(id).is_empty() && !collapsed {
                    total += count(tree, Some(id));
                }
            }
            total
        }
        count(self, None)
    }

    /// Borrowing-friendly indexed row lookup for `virtual_rows` builders.
    pub fn sidebar_row_at(&self, index: usize) -> Option<SidebarRow> {
        fn nth(
            tree: &DocumentTree,
            parent: Option<&str>,
            depth: u32,
            target: usize,
            cursor: &mut usize,
        ) -> Option<SidebarRow> {
            for id in tree.children_of(parent) {
                let Some(node) = tree.nodes.get(id) else {
                    continue;
                };
                if *cursor == target {
                    let has_children = !tree.child_ids(id).is_empty();
                    return Some(SidebarRow {
                        id: id.clone(),
                        kind: node.kind,
                        title: node.title.clone(),
                        depth,
                        parent_id: node.parent_id.clone(),
                        has_children,
                        collapsed: tree.collapsed.contains(id),
                    });
                }
                *cursor += 1;
                let has_children = !tree.child_ids(id).is_empty();
                let collapsed = tree.collapsed.contains(id);
                if has_children && !collapsed {
                    if let Some(row) = nth(tree, Some(id), depth + 1, target, cursor) {
                        return Some(row);
                    }
                }
            }
            None
        }
        let mut cursor = 0;
        nth(self, None, 0, index, &mut cursor)
    }

    fn push_rows(&self, parent: Option<&str>, depth: u32, rows: &mut Vec<SidebarRow>) {
        for id in self.children_of(parent) {
            let Some(node) = self.nodes.get(id) else {
                continue;
            };
            let has_children = !self.child_ids(id).is_empty();
            let collapsed = self.collapsed.contains(id);
            rows.push(SidebarRow {
                id: id.clone(),
                kind: node.kind,
                title: node.title.clone(),
                depth,
                parent_id: node.parent_id.clone(),
                has_children,
                collapsed,
            });
            if has_children && !collapsed {
                self.push_rows(Some(id), depth + 1, rows);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn room(id: &str, name: &str) -> chat_proto::v1::Room {
        chat_proto::v1::Room {
            id: id.to_owned(),
            kind: chat_proto::v1::RoomKind::Document as i32,
            name: name.to_owned(),
            ..Default::default()
        }
    }

    #[test]
    fn sync_sidebar_order_and_collapse() {
        let mut tree = DocumentTree::from_rooms(&[room("r1", "Spec"), room("r2", "Notes")]);
        let folder = tree.create_folder("Design").unwrap();
        tree.move_node("r2", Some(&folder), 0).unwrap();
        tree.toggle_collapsed(&folder);
        let rows = tree.sidebar_rows();
        assert_eq!(
            rows.iter().map(|r| r.title.as_str()).collect::<Vec<_>>(),
            vec!["Spec", "Design"]
        );
        assert!(rows[1].collapsed);
        tree.toggle_collapsed(&folder);
        let rows = tree.sidebar_rows();
        assert_eq!(rows[1].depth, 0);
        assert_eq!(rows[2].title, "Notes");
        assert_eq!(rows[2].depth, 1);

        // Sync updates names and prunes rooms missing on the server.
        tree.sync_rooms(&[room("r1", "Spec v2"), room("r3", "New")]);
        assert!(tree.node("r2").is_none());
        assert_eq!(tree.node("r1").unwrap().title, "Spec v2");
        assert!(tree.node("r3").is_some());
    }

    #[test]
    fn move_rejects_cycles_and_document_parents() {
        let mut tree = DocumentTree::new();
        tree.sync_rooms(&[room("doc1", "Doc")]);
        let a = tree.create_folder("A").unwrap();
        let b = tree.create_folder_in(Some(&a), "B").unwrap();
        let c = tree.create_folder_in(Some(&b), "C").unwrap();

        // Move A into its own descendant: cycle rejected.
        let err = tree.move_node(&a, Some(&c), 0).unwrap_err();
        assert_eq!(err.reason, "move_cycle");
        // Move a node into itself.
        assert_eq!(
            tree.move_node(&a, Some(&a), 0).unwrap_err().reason,
            "move_cycle"
        );
        // Documents cannot contain children.
        let err = tree.move_node(&a, Some("doc1"), 0).unwrap_err();
        assert_eq!(err.reason, "invalid_move");
        // Unknown parent.
        assert_eq!(
            tree.move_node(&a, Some("missing"), 0).unwrap_err().reason,
            "document_not_found"
        );

        // Valid move up to root, clamped index; ordering updates.
        tree.move_node(&c, None, 99).unwrap();
        assert_eq!(tree.root_ids().last().map(String::as_str), Some(c.as_str()));
        assert!(tree.child_ids(&b).is_empty());

        // Valid reorder between siblings.
        let d = tree.create_folder_in(Some(&a), "D").unwrap();
        tree.move_node(&d, Some(&a), 0).unwrap();
        assert_eq!(tree.child_ids(&a), &[d.clone(), b.clone()]);
        assert_eq!(tree.node(&d).unwrap().order, 0);
    }

    #[test]
    fn folder_removal_prunes_subtree_but_not_documents_outside() {
        let mut tree = DocumentTree::new();
        tree.sync_rooms(&[room("doc1", "Doc")]);
        let a = tree.create_folder("A").unwrap();
        let b = tree.create_folder_in(Some(&a), "B").unwrap();
        tree.move_node("doc1", Some(&a), 0).unwrap();
        assert!(tree.remove_node(&a));
        assert!(tree.node("doc1").is_none());
        assert!(tree.node(&b).is_none());
        assert!(tree.root_ids().is_empty());
    }
}
