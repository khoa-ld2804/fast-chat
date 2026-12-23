//! Documents UI host abstraction and workspace state bundle.

use crate::documents::state::DocumentState;
use crate::documents::tree::DocumentTree;

pub trait DocumentHost {
    fn document(&self) -> &DocumentState;
    fn document_mut(&mut self) -> &mut DocumentState;
    fn document_tree(&self) -> &DocumentTree;
    fn document_tree_mut(&mut self) -> &mut DocumentTree;
}

/// Standalone documents workspace state (sidebar tree + open document).
#[derive(Debug, Clone, PartialEq)]
pub struct DocumentWorkspace {
    pub document: DocumentState,
    pub tree: DocumentTree,
}

impl DocumentWorkspace {
    pub fn new(room_id: impl Into<String>) -> Self {
        Self {
            document: DocumentState::new(room_id),
            tree: DocumentTree::new(),
        }
    }
}

impl Default for DocumentWorkspace {
    fn default() -> Self {
        Self::new("")
    }
}

impl DocumentHost for DocumentWorkspace {
    fn document(&self) -> &DocumentState {
        &self.document
    }
    fn document_mut(&mut self) -> &mut DocumentState {
        &mut self.document
    }
    fn document_tree(&self) -> &DocumentTree {
        &self.tree
    }
    fn document_tree_mut(&mut self) -> &mut DocumentTree {
        &mut self.tree
    }
}
